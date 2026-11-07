const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');
const { formatCode } = require('../db/notify');

// Chỉ Admin lập và xem báo cáo vận hành
router.use(isAuthenticated, checkRole('admin'));

const PAGE_SIZE = 10;
const TYPES = ['inventory', 'maintenance', 'stock_in'];
const DEFAULT_CATEGORIES = ['Vi điều khiển', 'Cảm biến', 'Robot & cơ khí', 'Điện tử cơ bản', 'Phụ kiện', 'Dụng cụ', 'Khác'];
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
               ), 0) AS borrowing
        FROM equipment e ${byCat ? 'WHERE e.category = ?' : ''}
        ORDER BY e.code
    `).all(...(byCat ? [scope] : [])).map((r) => ({ ...r, stopped: Math.max(0, r.system - r.available - r.borrowing) }));
}

const sum = (arr, key) => arr.reduce((t, x) => t + (Number(x[key]) || 0), 0);

/* Dựng "ảnh chụp" số liệu của báo cáo theo loại.
   inventory: counts = { [equipmentId]: số kiểm kê thực tế } — thiếu thì mặc định bằng số hệ thống
   strict = true (khi lưu): báo lỗi nếu số kiểm kê không hợp lệ hoặc phạm vi không có thiết bị */
function buildSnapshot(type, { from, to, scope, counts }, strict) {
    const scopeLabel = scope === 'all' ? 'Toàn bộ kho thiết bị' : scope;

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

    let scope = type === 'maintenance' ? 'all' : clean(b.scope, 80) || 'all';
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
                   date(r.created_at, 'localtime') AS created_on, u.full_name AS author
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
        const scope = type === 'maintenance' ? 'all' : clean(req.query.scope, 80) || 'all';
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

module.exports = router;
