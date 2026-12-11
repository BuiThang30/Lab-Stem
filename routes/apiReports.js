const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');
const { formatCode } = require('../db/notify');

// Chỉ Admin lập và xem báo cáo vận hành
router.use(isAuthenticated, checkRole('admin'));

const PAGE_SIZE = 10;
const STAT_TYPES = ['stock_stats', 'movement', 'usage_frequency', 'room_usage', 'teacher_usage', 'teacher_plan'];   // báo cáo thống kê, số liệu dạng bảng
const TYPES = ['inventory', 'maintenance', 'stock_in', ...STAT_TYPES];
const NO_SCOPE = ['maintenance', 'room_usage', 'teacher_usage', 'teacher_plan'];   // không lọc theo lĩnh vực thiết bị
const DEFAULT_CATEGORIES = ['Vi điều khiển', 'Cảm biến', 'Robot & cơ khí', 'Điện tử cơ bản', 'Linh kiện', 'Phụ kiện', 'Dụng cụ', 'Khác'];
const MAX_COUNT = 99999;

const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const today = () => db.prepare("SELECT date('now', 'localtime') AS d").get().d;
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const isMonth = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
const days = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);

function categories() {
    const used = db.prepare("SELECT DISTINCT category FROM equipment WHERE category IS NOT NULL AND TRIM(category) <> ''").all().map((r) => r.category);
    return [...new Set([...DEFAULT_CATEGORIES, ...used])];
}

/* ---------- Số liệu kho: cùng cách tính với trang Kho thiết bị ----------
   Hệ thống = tổng số lượng · Đang mượn = đã giao − đã nhận lại (phiếu đang mượn / quá hạn)
   Đang kiểm tra / bảo dưỡng = tổng − khả dụng − đang mượn */
function stockLines(scope) {
    const byCat = scope && scope !== 'all';
    return db.prepare(`
        SELECT e.id, e.code, e.name, e.total_quantity AS system, e.available_quantity AS available,
               COALESCE((
                   SELECT SUM(MAX(0, COALESCE(i.delivered_qty, 0) - COALESCE(i.returned_qty, 0)))
                   FROM borrow_request_items i JOIN borrow_requests br ON br.id = i.request_id
                   WHERE i.equipment_id = e.id AND br.status IN ('borrowing', 'overdue')
               ), 0)
              + COALESCE((
                  SELECT SUM(i.quantity) FROM borrow_request_items i JOIN borrow_requests br ON br.id = i.request_id
                  WHERE i.equipment_id = e.id AND br.status = 'approved' AND br.stock_reserved = 1
              ), 0) AS borrowing
        FROM equipment e ${byCat ? 'WHERE e.category = ?' : ''}
        ORDER BY e.code
    `).all(...(byCat ? [scope] : [])).map((r) => ({ ...r, stopped: Math.max(0, r.system - r.available - r.borrowing) }));
}

const sum = (arr, key) => arr.reduce((t, x) => t + (Number(x[key]) || 0), 0);

/* ---------- Các báo cáo thống kê (stock_stats · movement · usage_frequency · room_usage · teacher_usage) ----------
   Dữ liệu dạng bảng: data.tables = [{ title, columns: [...], rows: [[...], ...] }], dùng chung cho xem trước, in PDF và xuất Excel. */
const { periodsOverlapping, PERIODS } = require('../db/periods');
const MAX_DETAIL_ROWS = 400;
const hm = (t) => String(t || '').slice(0, 5);
const mins = (a, b) => { const m = (x) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3, 5)); return Math.max(0, m(b) - m(a)); };
const hours = (m) => Math.round((m / 60) * 10) / 10;

// Số tiết của một buổi: đếm các tiết chạm tới; buổi ngoài khung tiết thì quy đổi 45 phút / tiết
function periodsOf(start, end) {
    const hit = periodsOverlapping(start, end);
    if (hit.length) {
        const a = hit[0], b = hit[hit.length - 1];
        const label = a.session === b.session ? (hit.length === 1 ? a.label : `Tiết ${a.no}–${b.no}`) : `${a.label}–${b.label}`;
        return { count: hit.length, label: `${label} (${a.session === 'morning' ? 'sáng' : 'chiều'})` };
    }
    return { count: Math.max(1, Math.ceil(mins(start, end) / 45)), label: `${start}–${end}` };
}

// Các buổi dùng phòng ĐÃ diễn ra trong kỳ (cùng cách tính với Sổ đầu bài)
function endedBookings(from, to) {
    return db.prepare(`
        SELECT rb.id, rb.usage_date AS date, rb.start_time AS s, rb.end_time AS e, rb.class_name, rb.lesson_name, rb.purpose,
               rm.name AS room, u.id AS teacher_id, u.full_name AS teacher
        FROM room_bookings rb JOIN rooms rm ON rm.id = rb.room_id JOIN users u ON u.id = rb.teacher_id
        WHERE rb.status IN ('approved', 'finished') AND rb.usage_date BETWEEN ? AND ?
          AND (rb.status = 'finished' OR datetime(rb.usage_date || ' ' || rb.end_time) <= datetime('now', 'localtime'))
        ORDER BY rb.usage_date, rb.start_time
    `).all(from, to).map((r) => {
        const s = hm(r.s), e = hm(r.e), p = periodsOf(s, e);
        return { ...r, s, e, periods: p.count, period_label: p.label, minutes: mins(s, e) };
    });
}

function buildStats(type, { from, to, scope }) {
    const byCat = scope !== 'all';
    const scopeLabel = byCat ? scope : 'Toàn bộ kho thiết bị';
    const catArgs = byCat ? [scope] : [];
    const wrap = (summary, tables) => ({ data: { scope, scope_label: scopeLabel, summary, tables } });

    if (type === 'stock_stats') {
        const cats = new Map(db.prepare('SELECT id, category FROM equipment').all().map((r) => [r.id, r.category || 'Khác']));
        const lines = stockLines(scope).map((l) => ({ ...l, category: cats.get(l.id) }));
        const perCat = new Map();
        lines.forEach((l) => {
            const c = perCat.get(l.category) || { codes: 0, system: 0, available: 0, borrowing: 0, stopped: 0 };
            c.codes++; c.system += l.system; c.available += l.available; c.borrowing += l.borrowing; c.stopped += l.stopped;
            perCat.set(l.category, c);
        });
        return wrap(
            { codes: lines.length, total: sum(lines, 'system'), available: sum(lines, 'available'), borrowing: sum(lines, 'borrowing'), stopped: sum(lines, 'stopped'), as_of: today() },
            [
                { title: 'Thống kê theo lĩnh vực', columns: ['Lĩnh vực', 'Số mã', 'Tổng', 'Khả dụng', 'Đang mượn', 'Bảo dưỡng / ngừng'],
                  rows: [...perCat.entries()].map(([c, v]) => [c, v.codes, v.system, v.available, v.borrowing, v.stopped]) },
                { title: 'Chi tiết từng thiết bị', columns: ['Mã', 'Thiết bị', 'Lĩnh vực', 'Tổng', 'Khả dụng', 'Đang mượn', 'Bảo dưỡng / ngừng'],
                  rows: lines.map((l) => [l.code, l.name, l.category, l.system, l.available, l.borrowing, l.stopped]) }
            ]);
    }

    if (type === 'movement') {
        const eq = db.prepare(`SELECT id, code, name, total_quantity FROM equipment ${byCat ? 'WHERE category = ?' : ''} ORDER BY code`).all(...catArgs);
        const q = (sql, ...a) => new Map(db.prepare(sql).all(...a).map((r) => [r.id, r.n]));
        const inRange = q('SELECT equipment_id AS id, SUM(quantity) AS n FROM equipment_stock_in WHERE received_date BETWEEN ? AND ? GROUP BY 1', from, to);
        const after = q('SELECT equipment_id AS id, SUM(quantity) AS n FROM equipment_stock_in WHERE received_date > ? GROUP BY 1', to);
        const lent = q(`SELECT i.equipment_id AS id, SUM(COALESCE(i.delivered_qty, 0)) AS n FROM borrow_request_items i JOIN borrow_requests br ON br.id = i.request_id
                        WHERE br.handed_at IS NOT NULL AND date(br.handed_at, 'localtime') BETWEEN ? AND ? GROUP BY 1`, from, to);
        const back = q(`SELECT i.equipment_id AS id, SUM(COALESCE(i.returned_qty, 0)) AS n FROM borrow_request_items i JOIN borrow_requests br ON br.id = i.request_id
                        WHERE br.returned_at IS NOT NULL AND date(br.returned_at, 'localtime') BETWEEN ? AND ? GROUP BY 1`, from, to);
        const bad = q(`SELECT equipment_id AS id, SUM(quantity) AS n FROM equipment_incidents WHERE date(created_at, 'localtime') BETWEEN ? AND ? GROUP BY 1`, from, to);
        const rows = [];
        eq.forEach((e) => {
            const g = (m) => m.get(e.id) || 0;
            const closing = e.total_quantity - g(after), opening = closing - g(inRange);
            if (opening <= 0 && closing <= 0 && !g(lent) && !g(back) && !g(bad)) return;   // chưa tồn tại trong kỳ
            rows.push([e.code, e.name, Math.max(0, opening), g(inRange), Math.max(0, closing), g(lent), g(back), g(bad)]);
        });
        const col = (i) => rows.reduce((t, r) => t + r[i], 0);
        return wrap(
            { codes: rows.length, opening: col(2), stock_in: col(3), closing: col(4), lent: col(5), returned: col(6), incidents: col(7) },
            [{ title: 'Biến động từng thiết bị trong kỳ', columns: ['Mã', 'Thiết bị', 'Đầu kỳ', 'Nhập thêm', 'Cuối kỳ', 'Cho mượn', 'Nhận lại', 'Hỏng / thiếu'], rows }]);
    }

    if (type === 'usage_frequency') {
        const rows = db.prepare(`
            SELECT e.code, e.name, COUNT(DISTINCT br.id) AS loans, COALESCE(SUM(i.delivered_qty), 0) AS qty,
                   COUNT(DISTINCT br.user_id) AS users, MAX(date(br.handed_at, 'localtime')) AS last_on
            FROM equipment e
            LEFT JOIN (borrow_request_items i JOIN borrow_requests br
                       ON br.id = i.request_id AND br.handed_at IS NOT NULL AND date(br.handed_at, 'localtime') BETWEEN ? AND ?)
                   ON i.equipment_id = e.id
            ${byCat ? 'WHERE e.category = ?' : ''}
            GROUP BY e.id ORDER BY loans DESC, qty DESC, e.code
        `).all(from, to, ...catArgs);
        const used = rows.filter((r) => r.last_on);
        return wrap(
            { codes: rows.length, used: used.length, unused: rows.length - used.length, loans: used.reduce((t, r) => t + r.loans, 0), quantity: used.reduce((t, r) => t + r.qty, 0) },
            [{ title: 'Tần suất sử dụng từng thiết bị', columns: ['Hạng', 'Mã', 'Thiết bị', 'Số lượt mượn', 'Số lượng đã giao', 'Số người mượn', 'Lần gần nhất'],
               rows: rows.map((r, i) => [r.last_on ? i + 1 : '—', r.code, r.name, r.last_on ? r.loans : 0, r.last_on ? r.qty : 0, r.last_on ? r.users : 0, r.last_on || 'Chưa sử dụng']) }]);
    }

    if (type === 'room_usage') {
        const list = endedBookings(from, to);
        const group = (keyFn, init) => { const m = new Map(); list.forEach((b) => { const k = keyFn(b); const g = m.get(k) || init(b); g.n++; g.p += b.periods; g.m += b.minutes; g.t.add(b.teacher_id); g.c.add(b.class_name || ''); m.set(k, g); }); return m; };
        const byRoom = group((b) => b.room, (b) => ({ k: b.room, n: 0, p: 0, m: 0, t: new Set(), c: new Set() }));
        const byDay = group((b) => b.date, (b) => ({ k: b.date, n: 0, p: 0, m: 0, t: new Set(), c: new Set() }));
        const days = new Set(list.map((b) => b.date)).size;
        return wrap(
            { sessions: list.length, periods: sum(list, 'periods'), hours: hours(sum(list, 'minutes')), rooms: byRoom.size, days },
            [
                { title: 'Theo phòng', columns: ['Phòng', 'Số lượt', 'Số tiết', 'Số giờ', 'Số giáo viên', 'Số lớp'],
                  rows: [...byRoom.values()].map((g) => [g.k, g.n, g.p, hours(g.m), g.t.size, [...g.c].filter(Boolean).length]) },
                { title: 'Theo ngày', columns: ['Ngày', 'Số lượt', 'Số tiết', 'Số giờ'],
                  rows: [...byDay.values()].map((g) => [g.k, g.n, g.p, hours(g.m)]) }
            ]);
    }

    if (type === 'teacher_plan') {
        const h = teacherReport(from, to);
        if (!h) return { error: 'Không có dữ liệu thiết bị của giáo viên trong kỳ này (chưa có kế hoạch được nhập và chưa có phiếu mượn nào được bàn giao).' };
        return { data: { scope, scope_label: scopeLabel, summary: h.summary, tables: h.tables, book: h.book } };
    }

    // teacher_usage
    const list = endedBookings(from, to);
    const teachers = new Map();
    const T = (id, name) => { if (!teachers.has(id)) teachers.set(id, { name, n: 0, p: 0, loans: 0, qty: 0 }); return teachers.get(id); };
    list.forEach((b) => { const t = T(b.teacher_id, b.teacher); t.n++; t.p += b.periods; });
    db.prepare(`
        SELECT u.id, u.full_name, COUNT(DISTINCT br.id) AS loans, COALESCE(SUM(i.delivered_qty), 0) AS qty
        FROM borrow_requests br JOIN users u ON u.id = br.user_id AND u.role = 'teacher'
        LEFT JOIN borrow_request_items i ON i.request_id = br.id
        WHERE br.handed_at IS NOT NULL AND date(br.handed_at, 'localtime') BETWEEN ? AND ? GROUP BY u.id
    `).all(from, to).forEach((r) => { const t = T(r.id, r.full_name); t.loans = r.loans; t.qty = r.qty; });
    const rows = [...teachers.values()].sort((a, b) => b.p - a.p || b.loans - a.loans || a.name.localeCompare(b.name, 'vi'));
    const detail = list.slice(0, MAX_DETAIL_ROWS).map((b) => [b.date, b.teacher, b.room, b.class_name || '—', b.period_label, b.lesson_name || b.purpose || '—']);
    return wrap(
        { teachers: rows.length, sessions: sum(rows, 'n'), periods: sum(rows, 'p'), loans: sum(rows, 'loans'), quantity: sum(rows, 'qty') },
        [
            { title: 'Theo giáo viên', columns: ['Giáo viên', 'Lượt dùng phòng STEM', 'Số tiết dùng phòng', 'Lượt mượn thiết bị', 'Số thiết bị đã nhận'],
              rows: rows.map((t) => [t.name, t.n, t.p, t.loans, t.qty]) },
            { title: `Chi tiết các buổi dùng phòng${list.length > MAX_DETAIL_ROWS ? ` (${MAX_DETAIL_ROWS} buổi đầu)` : ''}`, columns: ['Ngày', 'Giáo viên', 'Phòng', 'Lớp', 'Tiết', 'Nội dung'], rows: detail }
        ]);
}

/* Báo cáo thiết bị theo giáo viên — kỳ nào cũng cùng một mẫu (tổng hợp môn · tổng hợp giáo viên · mỗi môn một sheet).
   Học kỳ I: từ 01/08 đến 15/01, học kỳ II: từ 16/01 đến 31/07 (năm học bắt đầu tháng 8).
   - Kỳ nằm trong một học kỳ đã có kế hoạch nhập từ file (bảng teaching_plans, db/import-teaching-plan.js): xuất đúng như file thống kê gốc.
   - Các kỳ khác (hoặc chưa nhập kế hoạch): lấy từ phiếu mượn thật của giáo viên đã bàn giao trong từ ngày – đến ngày, cùng bố cục.
   Môn của giáo viên lấy từ bảng kế hoạch (nếu có), không có thì "Chưa phân môn". Dòng thiếu số lượng không cộng vào tổng. */
const dmy = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('/') : '');
const semOf = (d) => { const m = +d.slice(5, 7), day = +d.slice(8, 10); return m >= 8 || (m === 1 && day <= 15) ? 'I' : 'II'; };
const yearOf = (d) => { const y = +d.slice(0, 4), m = +d.slice(5, 7); const s = m >= 8 ? y : y - 1; return `${s}-${s + 1}`; };
function teacherReport(from, to) {
    const hasPlans = !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'teaching_plans'").get();
    let list = [], mode = 'loans', sem = semOf(from), year = yearOf(from);
    const oneTerm = semOf(from) === semOf(to) && yearOf(from) === yearOf(to);
    if (hasPlans && oneTerm) {
        list = db.prepare('SELECT * FROM teaching_plans WHERE school_year = ? AND semester = ? ORDER BY id').all(year, sem);
        if (list.length) mode = 'plan';
    }
    const termLabel = oneTerm ? `HK ${sem} ${year.replace('-', '–')}` : `${dmy(from)} – ${dmy(to)}`;
    const termShort = oneTerm ? `HK ${sem}` : 'kỳ này';

    if (mode === 'loans') {
        const subjOf = new Map();
        if (hasPlans) {
            const best = new Map();
            db.prepare('SELECT teacher_id, subject, COUNT(*) AS n FROM teaching_plans WHERE teacher_id IS NOT NULL GROUP BY teacher_id, subject').all()
                .forEach((r) => { const c = best.get(r.teacher_id); if (!c || r.n > c.n) best.set(r.teacher_id, r); });
            best.forEach((r, id) => subjOf.set(id, r.subject));
        }
        const order = hasPlans ? db.prepare('SELECT subject FROM teaching_plans GROUP BY subject ORDER BY MIN(id)').all().map((r) => r.subject) : [];
        const NONE = 'Chưa phân môn';
        const loans = db.prepare(`
            SELECT br.id, br.ticket_code, br.status, br.title, br.purpose, br.handed_at,
                   date(br.handed_at, 'localtime') AS handed, date(br.returned_at, 'localtime') AS returned, u.id AS teacher_id, u.full_name AS teacher
            FROM borrow_requests br JOIN users u ON u.id = br.user_id AND u.role = 'teacher'
            WHERE br.handed_at IS NOT NULL AND date(br.handed_at, 'localtime') BETWEEN ? AND ? ORDER BY br.handed_at, br.id
        `).all(from, to);
        const items = db.prepare(`SELECT e.name, COALESCE(i.delivered_qty, i.quantity) AS qty FROM borrow_request_items i JOIN equipment e ON e.id = i.equipment_id WHERE i.request_id = ? ORDER BY e.name`);
        const seq = new Map();
        list = loans.map((l) => {
            const it = items.all(l.id), subject = subjOf.get(l.teacher_id) || NONE, n = (seq.get(subject) || 0) + 1;
            seq.set(subject, n);
            return { subject, stt: n, teacher_name: l.teacher, grade: null, classes: '', class_count: null, lesson: l.title || l.purpose || '',
                equipment: it.map((i) => `${i.name} × ${i.qty}`).join('; '), term_plan: semOf(l.handed), qty_per_class: null,
                total_qty: it.reduce((t, i) => t + i.qty, 0), status: l.status === 'returned' ? 'expected' : 'needs_confirm',
                status_text: l.status === 'returned' ? `${termShort} đã trả` : l.status === 'overdue' ? 'Quá hạn' : 'Đang mượn',
                src_row: l.ticket_code, src_ref: dmy(l.handed) + (l.returned ? ' → ' + dmy(l.returned) : '') };
        });
        const rank = (m) => (m === NONE ? 1e6 : order.indexOf(m) < 0 ? 1e5 : order.indexOf(m));
        list.sort((x, y) => rank(x.subject) - rank(y.subject) || x.subject.localeCompare(y.subject, 'vi'));
        const per = new Map(); list.forEach((p) => { p.stt = (per.get(p.subject) || 0) + 1; per.set(p.subject, p.stt); });
    } else {
        list.forEach((p) => { p.status_text = p.status === 'expected' ? `${termShort} dự kiến` : `Cần xác nhận ${termShort}`; });
    }
    if (!list.length) return null;

    const add = (g, p) => {
        g.groups++;
        if (p.total_qty === null || p.total_qty === undefined) g.missing++; else if (p.status === 'expected') g.expected += p.total_qty; else g.confirm += p.total_qty;
        return g;
    };
    const blank = () => ({ groups: 0, expected: 0, confirm: 0, missing: 0 });
    const bySubject = new Map(), byTeacher = new Map();
    list.forEach((p) => {
        const g = bySubject.get(p.subject) || { ...blank(), teachers: new Set() };
        g.teachers.add(p.teacher_name); bySubject.set(p.subject, add(g, p));
        const k = `${p.subject}\u0000${p.teacher_name}`;
        byTeacher.set(k, add(byTeacher.get(k) || { ...blank(), subject: p.subject, teacher: p.teacher_name }, p));
    });
    const order = [...bySubject.keys()], teacherRows = [...byTeacher.values()], total = list.reduce(add, blank());
    const cExp = mode === 'plan' ? `Lượt TB ${termShort} dự kiến` : `Lượt TB ${termShort} đã trả`;
    const cConf = mode === 'plan' ? 'Lượt TB cần xác nhận' : 'Lượt TB đang mượn';
    return {
        summary: { mode, subjects: order.length, teachers: new Set(list.map((p) => p.teacher_name)).size, groups: total.groups, expected: total.expected, confirm: total.confirm, missing: total.missing, label: termLabel },
        book: {
            mode, label: termLabel, term: termShort, from, to,
            heads: { exp: cExp, conf: cConf },
            subjects: order.map((m) => ({
                name: m,
                rows: list.filter((p) => p.subject === m).map((p) => [p.stt, p.teacher_name, p.grade, p.classes || '', p.class_count, p.lesson || '', p.equipment || '',
                    p.term_plan || '', p.qty_per_class, p.total_qty, p.status_text, p.src_row, p.src_ref || ''])
            }))
        },
        tables: [
            { title: `Thiết bị ${termLabel} – tổng hợp theo môn`, columns: ['Môn', 'Số GV', 'Dòng GV–bài–khối', cExp, cConf, 'Dòng thiếu SL'],
              rows: [...order.map((m) => { const g = bySubject.get(m); return [m, g.teachers.size, g.groups, g.expected, g.confirm, g.missing]; }),
                     ['TỔNG CỘNG', teacherRows.length, total.groups, total.expected, total.confirm, total.missing]] },
            { title: `Thiết bị ${termLabel} – tổng hợp theo giáo viên`, columns: ['Môn', 'Giáo viên', 'Số nhóm bài-khối', cExp, cConf, 'Dòng thiếu SL'],
              rows: teacherRows.map((g) => [g.subject, g.teacher, g.groups, g.expected, g.confirm, g.missing]) },
            { title: `Thiết bị ${termLabel} – chi tiết${list.length > MAX_DETAIL_ROWS ? ` (${MAX_DETAIL_ROWS} dòng đầu)` : ''}`,
              columns: ['Môn', 'Giáo viên', 'Khối', 'Lớp phụ trách', 'Số lớp', 'Bài học / chuyên đề', 'Thiết bị', 'SL / lớp', 'Tổng lượt TB', 'Phân loại'],
              rows: list.slice(0, MAX_DETAIL_ROWS).map((p) => [p.subject, p.teacher_name, p.grade || '—', p.classes || '—', p.class_count || '—', p.lesson || '—', p.equipment || '—',
                  p.qty_per_class === null ? '—' : p.qty_per_class, p.total_qty === null ? '—' : p.total_qty, p.status_text]) }
        ]
    };
}

/* Dựng "ảnh chụp" số liệu của báo cáo theo loại.
   inventory: counts = { [equipmentId]: số kiểm kê thực tế } — thiếu thì mặc định bằng số hệ thống
   strict = true (khi lưu): báo lỗi nếu số kiểm kê không hợp lệ hoặc phạm vi không có thiết bị */
function buildSnapshot(type, { from, to, scope, counts }, strict) {
    const scopeLabel = scope === 'all' ? 'Toàn bộ kho thiết bị' : scope;
    if (STAT_TYPES.includes(type)) return buildStats(type, { from, to, scope });

    if (type === 'inventory') {
        const lines = stockLines(scope);
        if (strict && !lines.length) return { error: 'Phạm vi này chưa có thiết bị để kiểm kê.' };
        const items = [];
        for (const l of lines) {
            let counted = l.system;
            if (counts && Object.prototype.hasOwnProperty.call(counts, l.id)) {
                const raw = counts[l.id];
                counted = typeof raw === 'string' && raw.trim() === '' ? NaN : Number(raw);
                if (!Number.isInteger(counted) || counted < 0 || counted > MAX_COUNT) {
                    if (strict) return { error: `Số lượng kiểm kê của "${l.name}" phải là số nguyên từ 0 đến ${MAX_COUNT}.` };
                    counted = l.system;
                }
            }
            items.push({ id: l.id, code: l.code, name: l.name, system: l.system, counted });
        }
        return {
            data: {
                scope, scope_label: scopeLabel,
                summary: { total: sum(lines, 'system'), available: sum(lines, 'available'), borrowing: sum(lines, 'borrowing'), stopped: sum(lines, 'stopped') },
                items
            }
        };
    }

    if (type === 'maintenance') {
        const all = [];
        db.prepare(`
            SELECT ei.id, ei.status,
                   COALESCE(NULLIF(ei.title, ''), e.name || CASE ei.kind WHEN 'damaged' THEN ' hỏng' ELSE ' thiếu' END || ' · ' || ei.quantity || ' thiết bị') AS title,
                   date(ei.created_at, 'localtime') AS reported_on, date(ei.resolved_at, 'localtime') AS resolved_on
            FROM equipment_incidents ei JOIN equipment e ON e.id = ei.equipment_id
        `).all().forEach((r) => all.push({ code: formatCode('SC', r.id), ...r }));
        db.prepare(`
            SELECT ri.id, ri.status, ri.category || ' · ' || rm.name AS title,
                   date(ri.created_at, 'localtime') AS reported_on, date(ri.resolved_at, 'localtime') AS resolved_on
            FROM room_incidents ri JOIN rooms rm ON rm.id = ri.room_id
        `).all().forEach((r) => all.push({ code: formatCode('SP', r.id), ...r }));
        db.prepare(`
            SELECT m.id, m.status, m.title, date(m.created_at, 'localtime') AS reported_on, date(m.resolved_at, 'localtime') AS resolved_on
            FROM equipment_maintenance m
        `).all().forEach((r) => all.push({ code: formatCode('BD', r.id), ...r }));

        const inRange = (d) => d && d >= from && d <= to;
        const rows = all
            .filter((r) => inRange(r.reported_on) || inRange(r.resolved_on))
            .sort((a, b) => (a.reported_on < b.reported_on ? -1 : a.reported_on > b.reported_on ? 1 : a.code.localeCompare(b.code)))
            .map((r) => ({ code: r.code, title: r.title, status: r.status, reported_on: r.reported_on, resolved_on: r.resolved_on || '' }));
        const n = (s) => rows.filter((r) => r.status === s).length;
        return { data: { scope: 'all', scope_label: scopeLabel, summary: { total: rows.length, new: n('new'), processing: n('processing'), resolved: n('resolved') }, rows } };
    }

    // stock_in
    const byCat = scope !== 'all';
    const rows = db.prepare(`
        SELECT s.received_date AS date, e.code, e.name, s.quantity, COALESCE(s.source, '') AS source
        FROM equipment_stock_in s JOIN equipment e ON e.id = s.equipment_id
        WHERE s.received_date BETWEEN ? AND ? ${byCat ? 'AND e.category = ?' : ''}
        ORDER BY s.received_date, e.code
    `).all(from, to, ...(byCat ? [scope] : []));
    return {
        data: {
            scope, scope_label: scopeLabel,
            summary: { entries: rows.length, quantity: sum(rows, 'quantity'), codes: new Set(rows.map((r) => r.code)).size },
            rows
        }
    };
}

/* Kiểm tra dữ liệu gửi lên khi lưu nháp / xem trước */
function parseBody(b) {
    b = b || {};
    const type = String(b.type || '');
    if (!TYPES.includes(type)) return { error: 'Chọn loại báo cáo.' };
    const name = clean(b.name, 150);
    if (!name) return { error: 'Nhập tên báo cáo.' };
    const from = clean(b.period_from, 10);
    const to = clean(b.period_to, 10);
    if (!isDate(from)) return { error: 'Chọn ngày bắt đầu kỳ báo cáo.' };
    if (!isDate(to)) return { error: 'Chọn ngày kết thúc kỳ báo cáo.' };
    if (from > to) return { error: 'Ngày bắt đầu không được sau ngày kết thúc.' };
    if (days(from, to) > 366) return { error: 'Kỳ báo cáo tối đa 12 tháng.' };

    let scope = NO_SCOPE.includes(type) ? 'all' : clean(b.scope, 80) || 'all';
    if (scope !== 'all' && !categories().includes(scope)) return { error: 'Phạm vi báo cáo không hợp lệ.' };

    const counts = b.counts && typeof b.counts === 'object' && !Array.isArray(b.counts) ? b.counts : {};
    const snap = buildSnapshot(type, { from, to, scope, counts }, true);
    if (snap.error) return snap;

    return { type, name, from, to, scope, comment: clean(b.comment, 2000), proposal: clean(b.proposal, 2000), data: snap.data };
}

/* ---------- Thẻ số liệu theo tháng ---------- */
function monthStats(month) {
    const one = (sql) => db.prepare(sql).get(month).c;
    const resolvedIn = (table) => `SELECT COUNT(*) AS c FROM ${table} WHERE status = 'resolved' AND strftime('%Y-%m', resolved_at, 'localtime') = ?`;
    const openIn = (table) => db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE status <> 'resolved'`).get().c;
    return {
        loans_done: one("SELECT COUNT(*) AS c FROM borrow_requests WHERE status = 'returned' AND strftime('%Y-%m', returned_at, 'localtime') = ?"),
        // Lịch đã kết thúc: đã nhận trả, hoặc đã duyệt và quá giờ kết thúc
        room_uses: one(`
            SELECT COUNT(*) AS c FROM room_bookings
            WHERE status IN ('approved', 'finished') AND substr(usage_date, 1, 7) = ?
              AND (status = 'finished' OR datetime(usage_date || ' ' || end_time) <= datetime('now', 'localtime'))`),
        incidents_resolved: one(resolvedIn('equipment_incidents')) + one(resolvedIn('room_incidents')) + one(resolvedIn('equipment_maintenance')),
        incidents_open: openIn('equipment_incidents') + openIn('room_incidents') + openIn('equipment_maintenance')
    };
}

const monthOf = (q) => (isMonth(String(q || '')) ? q : today().slice(0, 7));
const pageOf = (rows, page) => {
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    const cur = Math.min(Math.max(1, parseInt(page, 10) || 1), pages);
    return { data: rows.slice((cur - 1) * PAGE_SIZE, cur * PAGE_SIZE), total: rows.length, page: cur, pages };
};

/* ---------- GET /api/reports?type=all|inventory|maintenance|stock_in&q=&month=YYYY-MM&page= ---------- */
router.get('/', (req, res) => {
    try {
        const type = TYPES.includes(req.query.type) ? req.query.type : 'all';
        const q = clean(req.query.q, 80).toLowerCase();
        const month = monthOf(req.query.month);

        const rows = db.prepare(`
            SELECT r.id, r.type, r.name, r.period_from, r.period_to, r.status,
                   date(r.created_at, 'localtime') AS created_on, u.full_name AS author,
                   (SELECT COUNT(*) FROM report_submissions s WHERE s.report_id = r.id) AS sent_count,
                   (SELECT date(MAX(s.sent_at), 'localtime') FROM report_submissions s WHERE s.report_id = r.id) AS sent_on
            FROM reports r LEFT JOIN users u ON u.id = r.created_by
            ORDER BY r.id DESC
        `).all()
            .map((r) => ({ ...r, code: formatCode('BC', r.id) }))
            .filter((r) => (type === 'all' || r.type === type) && (!q || `${r.code} ${r.name}`.toLowerCase().includes(q)));

        res.status(200).json({ success: true, stats: monthStats(month), month, ...pageOf(rows, req.query.page) });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- GET /api/reports/logbook?q=&month=&page= — sổ đầu bài: các buổi dùng phòng đã kết thúc ---------- */
router.get('/logbook', (req, res) => {
    try {
        const q = clean(req.query.q, 80).toLowerCase();
        const month = monthOf(req.query.month);

        const rows = db.prepare(`
            SELECT rb.id, rb.usage_date, rb.start_time, rb.end_time, rb.class_name, rb.lesson_name, rb.purpose,
                   rb.status, rb.handed_at, rm.name AS room_name, u.full_name AS teacher
            FROM room_bookings rb
            JOIN rooms rm ON rm.id = rb.room_id
            JOIN users u ON u.id = rb.teacher_id
            WHERE rb.status IN ('approved', 'finished') AND substr(rb.usage_date, 1, 7) = ?
              AND (rb.status = 'finished' OR datetime(rb.usage_date || ' ' || rb.end_time) <= datetime('now', 'localtime'))
            ORDER BY rb.usage_date DESC, rb.start_time DESC
        `).all(month).map((r) => ({
            id: r.id, date: r.usage_date, start: String(r.start_time).slice(0, 5), end: String(r.end_time).slice(0, 5),
            room: r.room_name, teacher: r.teacher, class_name: r.class_name || '',
            title: r.lesson_name || r.purpose || 'Sử dụng phòng',
            state: r.status === 'finished' ? 'returned' : r.handed_at ? 'unreturned' : 'none'
        })).filter((r) => !q || `${r.room} ${r.teacher} ${r.class_name} ${r.title}`.toLowerCase().includes(q));

        res.status(200).json({ success: true, stats: monthStats(month), month, ...pageOf(rows, req.query.page) });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- GET /api/reports/meta — dữ liệu cho form lập báo cáo ---------- */
router.get('/meta', (req, res) => {
    const t = today();
    const [y, m] = t.split('-').map(Number);
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const pad = (n) => String(n).padStart(2, '0');
    res.status(200).json({ success: true, categories: categories(), today: t, month_from: `${y}-${pad(m)}-01`, month_to: `${y}-${pad(m)}-${pad(last)}` });
});

/* ---------- GET /api/reports/live?type=&from=&to=&scope= — số liệu hiện tại để điền form ---------- */
router.get('/live', (req, res) => {
    try {
        const type = String(req.query.type || '');
        const from = clean(req.query.from, 10);
        const to = clean(req.query.to, 10);
        const scope = NO_SCOPE.includes(type) ? 'all' : clean(req.query.scope, 80) || 'all';
        if (!TYPES.includes(type)) return fail(res, 400, 'Loại báo cáo không hợp lệ.');
        if (!isDate(from) || !isDate(to) || from > to) return fail(res, 400, 'Kỳ báo cáo không hợp lệ.');
        if (scope !== 'all' && !categories().includes(scope)) return fail(res, 400, 'Phạm vi báo cáo không hợp lệ.');
        res.status(200).json({ success: true, ...buildSnapshot(type, { from, to, scope }, false) });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- POST /api/reports — lưu nháp mới ---------- */
router.post('/', (req, res) => {
    try {
        const p = parseBody(req.body);
        if (p.error) return fail(res, 400, p.error);
        const r = db.prepare(`
            INSERT INTO reports (type, name, period_from, period_to, scope, comment, proposal, data, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(p.type, p.name, p.from, p.to, p.scope, p.comment, p.proposal, JSON.stringify(p.data), req.session.user.id);
        res.status(201).json({ success: true, id: r.lastInsertRowid, code: formatCode('BC', r.lastInsertRowid) });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

const idOf = (req) => {
    const id = Number(req.params.id);
    return Number.isInteger(id) && id > 0 ? id : null;
};

/* ---------- GET /api/reports/:id — chi tiết (dùng cho sửa nháp và xem trước) ---------- */
router.get('/:id', (req, res) => {
    try {
        const id = idOf(req);
        if (!id) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const r = db.prepare(`
            SELECT r.*, date(r.created_at, 'localtime') AS created_on, date(r.completed_at, 'localtime') AS completed_on, u.full_name AS author
            FROM reports r LEFT JOIN users u ON u.id = r.created_by WHERE r.id = ?
        `).get(id);
        if (!r) return fail(res, 404, 'Không tìm thấy báo cáo này.');
        let data = {};
        try { data = JSON.parse(r.data || '{}'); } catch (e) { /* dữ liệu hỏng: trả rỗng */ }
        res.status(200).json({
            success: true,
            report: {
                id: r.id, code: formatCode('BC', r.id), type: r.type, name: r.name, status: r.status,
                period_from: r.period_from, period_to: r.period_to, scope: r.scope || 'all',
                comment: r.comment || '', proposal: r.proposal || '', author: r.author || '',
                created_on: r.created_on, completed_on: r.completed_on || '', data
            }
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- GET /api/reports/:id/export — tải file Excel (chỉ báo cáo "Thống kê thiết bị theo giáo viên") ----------
   Dựng lại đúng file thống kê gốc: Tổng hợp môn · Tổng hợp giáo viên · mỗi môn một sheet. */
router.get('/:id/export', async (req, res) => {
    try {
        const id = idOf(req);
        if (!id) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const r = db.prepare('SELECT type, data FROM reports WHERE id = ?').get(id);
        if (!r) return fail(res, 404, 'Không tìm thấy báo cáo này.');
        let data = {};
        try { data = JSON.parse(r.data || '{}'); } catch (e) { /* dữ liệu hỏng */ }
        if (r.type !== 'teacher_plan' || !data.book) return fail(res, 400, 'Báo cáo này không có bản xuất Excel dựng sẵn.');
        let build;
        try { build = require('../services/planWorkbook').build; }
        catch (e) { return fail(res, 501, 'Thiếu thư viện exceljs trên máy chủ. Chạy "npm install" rồi khởi động lại.'); }
        const buf = await build(data.book, data.tables || []);
        res.set({
            'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition': 'attachment; filename="Thong_ke_so_luong_thiet_bi_theo_giao_vien.xlsx"'
        });
        res.send(Buffer.from(buf));
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- DELETE /api/reports/:id — xóa bản nháp (báo cáo đã hoàn tất thì giữ lại) ---------- */
router.delete('/:id', (req, res) => {
    try {
        const id = idOf(req);
        if (!id) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const row = db.prepare('SELECT status FROM reports WHERE id = ?').get(id);
        if (!row) return fail(res, 404, 'Không tìm thấy báo cáo này.');
        if (row.status !== 'draft') return fail(res, 409, 'Chỉ xóa được bản nháp. Báo cáo đã hoàn tất không thể xóa.');
        db.transaction(() => {
            db.prepare('DELETE FROM report_submissions WHERE report_id = ?').run(id);
            db.prepare('DELETE FROM reports WHERE id = ?').run(id);
        })();
        res.json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- PUT /api/reports/:id — cập nhật bản nháp ---------- */
router.put('/:id', (req, res) => {
    try {
        const id = idOf(req);
        if (!id) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const row = db.prepare('SELECT status FROM reports WHERE id = ?').get(id);
        if (!row) return fail(res, 404, 'Không tìm thấy báo cáo này.');
        if (row.status !== 'draft') return fail(res, 409, 'Báo cáo đã hoàn tất, không thể chỉnh sửa.');

        const p = parseBody(req.body);
        if (p.error) return fail(res, 400, p.error);
        db.prepare(`
            UPDATE reports SET type = ?, name = ?, period_from = ?, period_to = ?, scope = ?, comment = ?, proposal = ?, data = ?,
                   updated_at = CURRENT_TIMESTAMP
            WHERE id = ? AND status = 'draft'
        `).run(p.type, p.name, p.from, p.to, p.scope, p.comment, p.proposal, JSON.stringify(p.data), id);
        res.status(200).json({ success: true, id, code: formatCode('BC', id) });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- POST /api/reports/:id/complete — hoàn tất báo cáo (khi xuất PDF) ---------- */
router.post('/:id/complete', (req, res) => {
    try {
        const id = idOf(req);
        if (!id) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const row = db.prepare('SELECT status FROM reports WHERE id = ?').get(id);
        if (!row) return fail(res, 404, 'Không tìm thấy báo cáo này.');
        if (row.status === 'draft') {
            db.prepare("UPDATE reports SET status = 'completed', completed_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'draft'").run(id);
        }
        res.status(200).json({ success: true, id, code: formatCode('BC', id) });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- Gửi báo cáo cấp trên ----------
   Hệ thống không tự gửi email: ghi lại mỗi lần gửi (gửi cho ai, hình thức nào, ngày nào) để báo cáo luôn có dấu vết đã nộp. */
const METHODS = ['file', 'email', 'paper'];

router.get('/:id/submissions', (req, res) => {
    const id = idOf(req);
    if (!id) return fail(res, 400, 'Yêu cầu không hợp lệ');
    const rows = db.prepare(`
        SELECT s.id, s.recipient, s.method, s.note, s.sent_at, u.full_name AS sender
        FROM report_submissions s LEFT JOIN users u ON u.id = s.sent_by
        WHERE s.report_id = ? ORDER BY s.id DESC
    `).all(id);
    res.status(200).json({ success: true, data: rows });
});

router.post('/:id/submissions', (req, res) => {
    try {
        const id = idOf(req);
        if (!id) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const row = db.prepare('SELECT status FROM reports WHERE id = ?').get(id);
        if (!row) return fail(res, 404, 'Không tìm thấy báo cáo này.');
        if (row.status !== 'completed') return fail(res, 409, 'Hãy hoàn tất báo cáo (xuất PDF) trước khi gửi cấp trên.');
        const recipient = clean((req.body || {}).recipient, 150);
        if (!recipient) return fail(res, 400, 'Nhập đơn vị hoặc người nhận báo cáo.');
        const method = METHODS.includes((req.body || {}).method) ? req.body.method : 'file';
        const note = clean((req.body || {}).note, 500);
        const r = db.prepare('INSERT INTO report_submissions (report_id, recipient, method, note, sent_by) VALUES (?, ?, ?, ?, ?)')
            .run(id, recipient, method, note || null, req.session.user.id);
        res.status(201).json({ success: true, id: r.lastInsertRowid });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;
