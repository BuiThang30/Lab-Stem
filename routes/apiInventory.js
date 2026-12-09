const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');
const { formatCode } = require('../db/notify');

// Chỉ Admin được quản lý kho
router.use(isAuthenticated, checkRole('admin'));

const PAGE_SIZE = 10;
const FILTERS = ['all', 'available', 'borrowing', 'maintenance'];
const DEFAULT_CATEGORIES = ['Vi điều khiển', 'Cảm biến', 'Robot & cơ khí', 'Điện tử cơ bản', 'Linh kiện', 'Phụ kiện', 'Dụng cụ', 'Khác'];
const MAX_IMAGE = 5 * 1024 * 1024;
const UPLOAD_DIR = path.join(__dirname, '..', 'uploads', 'equipment');

const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const today = () => db.prepare("SELECT date('now', 'localtime') AS d").get().d;

/* Bảng tạm "v": mỗi thiết bị kèm số đang mượn, số ngừng cho mượn và nhãn tình trạng.
   - Đang mượn  = đã giao − đã nhận lại, theo các phiếu đang mượn / quá hạn, cộng số đã duyệt đang giữ chỗ chờ bàn giao
   - Ngừng cho mượn = tổng − khả dụng − đang mượn (thiết bị hỏng / đang kiểm tra / bảo dưỡng chưa trả về kho) */
const VIEW = `
    SELECT e.*,
           b.borrowing AS borrowing,
           MAX(0, e.total_quantity - e.available_quantity - b.borrowing) AS stopped,
           EXISTS (SELECT 1 FROM equipment_incidents ei
                   WHERE ei.equipment_id = e.id AND ei.kind = 'damaged' AND ei.status = 'processing') AS in_maintenance
    FROM (
        SELECT eq.*, COALESCE((
            SELECT SUM(MAX(0, COALESCE(i.delivered_qty, 0) - COALESCE(i.returned_qty, 0)))
            FROM borrow_request_items i JOIN borrow_requests br ON br.id = i.request_id
            WHERE i.equipment_id = eq.id AND br.status IN ('borrowing', 'overdue')
        ), 0)
        + COALESCE((
                  SELECT SUM(i.quantity) FROM borrow_request_items i JOIN borrow_requests br ON br.id = i.request_id
                  WHERE i.equipment_id = eq.id AND br.status = 'approved' AND br.stock_reserved = 1
              ), 0) AS borrowing FROM equipment eq
    ) b
    JOIN equipment e ON e.id = b.id
`;

const present = (r) => ({
    id: r.id, code: r.code, name: r.name, category: r.category || '',
    location: r.location || '', description: r.description || '', specs: r.specs || '', usage_note: r.usage_notes || '', image: r.image || null,
    total: r.total_quantity, available: r.available_quantity,
    borrowing: r.borrowing, stopped: r.stopped,
    // đang kiểm tra / bảo dưỡng / hết hàng / khả dụng
    state: r.stopped > 0 ? (r.in_maintenance ? 'maintenance' : 'checking')
         : (r.available_quantity <= 0 && r.total_quantity > 0 ? 'empty' : 'ok')
});

function categories() {
    const used = db.prepare("SELECT DISTINCT category FROM equipment WHERE category IS NOT NULL AND TRIM(category) <> ''").all().map(r => r.category);
    return [...new Set([...DEFAULT_CATEGORIES, ...used])];
}

/* ---------- GET /api/inventory?filter=&q=&page= ---------- */
router.get('/', (req, res) => {
    try {
        const filter = FILTERS.includes(req.query.filter) ? req.query.filter : 'all';
        const q = clean(req.query.q, 80);
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);

        const where = [];
        const args = [];
        if (filter === 'available') where.push('available_quantity > 0');
        if (filter === 'borrowing') where.push('borrowing > 0');
        if (filter === 'maintenance') where.push('stopped > 0');
        if (q) {
            const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
            where.push("(name LIKE ? ESCAPE '\\' OR code LIKE ? ESCAPE '\\' OR COALESCE(location, '') LIKE ? ESCAPE '\\' OR COALESCE(category, '') LIKE ? ESCAPE '\\')");
            args.push(like, like, like, like);
        }
        const cond = where.length ? 'WHERE ' + where.join(' AND ') : '';

        const total = db.prepare(`SELECT COUNT(*) AS c FROM (${VIEW}) ${cond}`).get(...args).c;
        const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
        const cur = Math.min(page, pages);
        const rows = db.prepare(`SELECT * FROM (${VIEW}) ${cond} ORDER BY code LIMIT ? OFFSET ?`)
            .all(...args, PAGE_SIZE, (cur - 1) * PAGE_SIZE);

        const s = db.prepare(`
            SELECT COUNT(*) AS codes, COALESCE(SUM(total_quantity), 0) AS total, COALESCE(SUM(available_quantity), 0) AS available,
                   COALESCE(SUM(borrowing), 0) AS borrowing, COALESCE(SUM(stopped), 0) AS stopped
            FROM (${VIEW})
        `).get();

        res.status(200).json({ success: true, stats: s, data: rows.map(present), total, page: cur, pages });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- GET /api/inventory/meta — dữ liệu cho form thêm thiết bị ---------- */
router.get('/meta', (req, res) => {
    res.status(200).json({ success: true, categories: categories(), today: today() });
});

/* Lưu ảnh từ data URL (JPG / PNG, tối đa 5 MB). Trả về đường dẫn công khai hoặc { error } */
function saveImage(dataUrl) {
    const m = /^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(dataUrl || ''));
    if (!m) return { error: 'Ảnh phải là JPG hoặc PNG.' };
    const buf = Buffer.from(m[2], 'base64');
    if (buf.length === 0) return { error: 'Tệp ảnh trống.' };
    if (buf.length > MAX_IMAGE) return { error: 'Ảnh vượt quá 5 MB.' };
    const isPng = buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const isJpg = buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    if (!isPng && !isJpg) return { error: 'Tệp không phải ảnh JPG hoặc PNG hợp lệ.' };
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
    const name = crypto.randomBytes(12).toString('hex') + (isPng ? '.png' : '.jpg');
    fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
    return { url: `/uploads/equipment/${name}`, file: path.join(UPLOAD_DIR, name) };
}

/* ---------- POST /api/inventory — thêm thiết bị mới vào kho
   { name, code, category, description, specs, quantity, location, received_date, source, image? (data URL) } ---------- */
router.post('/', (req, res) => {
    let saved = null;
    try {
        const b = req.body || {};
        const name = clean(b.name, 120);
        const code = clean(b.code, 40).toUpperCase();
        const category = clean(b.category, 60);
        const location = clean(b.location, 120);
        const description = clean(b.description, 1000);
        const specs = clean(b.specs, 1000);
        const usageNote = clean(b.usage_note, 1000);
        const source = clean(b.source, 200);
        const quantity = Number(b.quantity);
        const date = clean(b.received_date, 10);

        if (!name) return fail(res, 400, 'Nhập tên thiết bị.');
        if (!code) return fail(res, 400, 'Nhập mã thiết bị.');
        if (!/^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(code)) return fail(res, 400, 'Mã thiết bị chỉ gồm chữ, số, dấu gạch ngang, gạch dưới hoặc dấu chấm (2–40 ký tự).');
        if (!category || !categories().includes(category)) return fail(res, 400, 'Chọn lĩnh vực.');
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) return fail(res, 400, 'Số lượng nhập phải là số nguyên từ 1 đến 9999.');
        if (!location) return fail(res, 400, 'Nhập vị trí lưu trữ.');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(Date.parse(date))) return fail(res, 400, 'Chọn ngày nhập kho.');
        if (date > today()) return fail(res, 400, 'Ngày nhập kho không được ở tương lai.');
        if (db.prepare('SELECT 1 FROM equipment WHERE code = ?').get(code)) return fail(res, 409, `Mã thiết bị ${code} đã có trong kho.`);

        if (b.image) {
            saved = saveImage(b.image);
            if (saved.error) return fail(res, 400, saved.error);
        }

        const adminId = req.session.user.id;
        const id = db.transaction(() => {
            const eid = db.prepare(`
                INSERT INTO equipment (code, name, category, total_quantity, available_quantity, status, location, description, specs, usage_notes, image, managed_by)
                VALUES (?, ?, ?, ?, ?, 'available', ?, ?, ?, ?, ?, ?)
            `).run(code, name, category, quantity, quantity, location, description || null, specs || null, usageNote || null, saved ? saved.url : null, adminId).lastInsertRowid;
            db.prepare(`
                INSERT INTO equipment_stock_in (equipment_id, quantity, received_date, source, created_by) VALUES (?, ?, ?, ?, ?)
            `).run(eid, quantity, date, source || null, adminId);
            return eid;
        })();
        res.status(201).json({ success: true, id });
    } catch (error) {
        if (saved && saved.file) fs.unlink(saved.file, () => {});   // không để lại ảnh mồ côi khi lưu DB thất bại
        res.status(500).json({ success: false, message: error.message });
    }
});

/* =====================================================================================
   NHẬP KHO HÀNG LOẠT  (phải đặt TRƯỚC các route '/:id')
   ===================================================================================== */
const MAX_IMPORT_ROWS = 1000;
const CODE_RE = /^[A-Z0-9][A-Z0-9._-]{1,39}$/;
// So khớp lĩnh vực không phân biệt hoa/thường và dấu tiếng Việt
const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();

// Năm học bắt đầu từ tháng 8: 12/11/2026 -> '2026-2027'; 05/03/2027 -> '2026-2027'
function schoolYearOf(ymd) {
    const y = Number(ymd.slice(0, 4)), m = Number(ymd.slice(5, 7));
    return m >= 8 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
}
const validYear = (s) => /^\d{4}-\d{4}$/.test(s) && Number(s.slice(5)) === Number(s.slice(0, 4)) + 1;
const prevYear = (s) => `${Number(s.slice(0, 4)) - 1}-${Number(s.slice(0, 4))}`;
const nextYear = (s) => `${Number(s.slice(5))}-${Number(s.slice(5)) + 1}`;

// Chấp nhận YYYY-MM-DD hoặc DD/MM/YYYY (tệp Excel của người dùng); trả về YYYY-MM-DD hoặc null
function normDate(v) {
    const s = String(v ?? '').trim();
    if (!s) return '';
    let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s), y, mo, d;
    if (m) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = /^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})$/.exec(s))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
    else return null;
    const iso = `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return new Date(iso + 'T00:00:00Z').toISOString().slice(0, 10) === iso ? iso : null;
}

/* Kiểm tra từng dòng của tệp; KHÔNG ghi gì vào DB.
   action: create (mã mới → thêm thiết bị) · restock (mã đã có → cộng thêm số lượng) · invalid (lỗi → bỏ qua) */
function checkImportRows(rows) {
    const cats = new Map(categories().map(c => [fold(c), c]));
    const t = today();
    const seen = new Map();
    const byCode = db.prepare('SELECT id, name, total_quantity FROM equipment WHERE code = ?');
    return rows.map((r, i) => {
        const row = Number.isInteger(Number(r.row)) && Number(r.row) > 0 ? Number(r.row) : i + 1;
        const code = clean(r.code, 40).toUpperCase();
        const name = clean(r.name, 120);
        const catRaw = clean(r.category, 60);
        const location = clean(r.location, 120);
        const qtyRaw = String(r.quantity ?? '').trim();
        const quantity = Number(qtyRaw.replace(/[.,\s]/g, ''));
        const date = normDate(r.received_date);
        const out = {
            row, code, name, category: cats.get(fold(catRaw)) || catRaw, location,
            description: clean(r.description, 1000), specs: clean(r.specs, 1000), usage_note: clean(r.usage_note, 1000),
            source: clean(r.source, 200), quantity: Number.isFinite(quantity) ? quantity : 0,
            received_date: date || t, action: 'invalid', issues: [], existing: null
        };
        const bad = (msg) => out.issues.push(msg);

        if (!code) bad('Thiếu mã thiết bị');
        else if (!CODE_RE.test(code)) bad('Mã chỉ gồm chữ, số, - _ . (2–40 ký tự)');
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) bad('Số lượng phải là số nguyên từ 1 đến 9999');
        if (date === null) bad('Ngày nhập kho không hợp lệ (dùng dd/mm/yyyy)');
        else if (date && date > t) bad('Ngày nhập kho ở tương lai');

        if (code && CODE_RE.test(code)) {
            if (seen.has(code)) bad(`Trùng mã với dòng ${seen.get(code)} trong tệp`);
            else seen.set(code, row);
            const ex = byCode.get(code);
            if (ex) {
                out.existing = { id: ex.id, name: ex.name, total: ex.total_quantity };
                if (name && fold(name) !== fold(ex.name)) out.issues.push(`note:Tên trong tệp khác tên đang lưu (“${ex.name}”) — giữ tên cũ`);
            } else {
                if (!name) bad('Thiếu tên thiết bị');
                if (!catRaw) bad('Thiếu lĩnh vực');
                else if (!cats.has(fold(catRaw))) bad(`Lĩnh vực “${catRaw}” chưa có trong danh mục`);
                if (!location) bad('Thiếu vị trí lưu trữ');
            }
        }
        const errors = out.issues.filter(s => !s.startsWith('note:'));
        out.action = errors.length ? 'invalid' : out.existing ? 'restock' : 'create';
        out.issues = out.issues.map(s => s.replace(/^note:/, ''));
        out.has_error = errors.length > 0;
        return out;
    });
}

const readRows = (req, res) => {
    const rows = req.body && req.body.rows;
    if (!Array.isArray(rows) || !rows.length) { fail(res, 400, 'Tệp không có dòng dữ liệu nào.'); return null; }
    if (rows.length > MAX_IMPORT_ROWS) { fail(res, 400, `Mỗi lần nhập tối đa ${MAX_IMPORT_ROWS} dòng. Hãy tách tệp.`); return null; }
    return rows;
};

/* ---------- GET /api/inventory/import/template — biểu mẫu nhập kho (CSV UTF-8, mở được bằng Excel) ---------- */
router.get('/import/template', (req, res) => {
    const q = (v) => /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
    const rows = [
        ['Mã thiết bị', 'Tên thiết bị', 'Lĩnh vực', 'Số lượng nhập', 'Vị trí lưu trữ', 'Ngày nhập kho', 'Nguồn nhập / chứng từ', 'Mô tả ngắn', 'Thông số kỹ thuật', 'Lưu ý khi sử dụng'],
        ['ARD-UNO-R3', 'Arduino Uno R3', 'Vi điều khiển', '20', 'Tủ A1 · Ngăn 02', '01/09/2026', 'Phiếu nhập 015/2026', 'Bo mạch vi điều khiển cho học sinh', 'ATmega328P, 5V, 16 MHz', 'Không cấp nguồn quá 12V'],
        ['LK-LED-5MM-DO', 'LED 5mm đỏ', 'Linh kiện', '200', 'Tủ C1 · Hộp 03', '01/09/2026', 'Phiếu nhập 016/2026', 'Đèn LED đơn sắc', '5mm, 2V, 20mA', 'Cần điện trở hạn dòng'],
        ['SEN-HCSR04', 'Cảm biến siêu âm HC-SR04', 'Cảm biến', '30', 'Tủ B2 · Ngăn 01', '01/09/2026', 'Phiếu nhập 015/2026', '', '', '']
    ];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="mau-nhap-kho.csv"');
    res.send('\ufeff' + rows.map(r => r.map(q).join(',')).join('\r\n'));
});

/* ---------- GET /api/inventory/import/info — danh mục lĩnh vực + hướng dẫn cột (cho trang nhập và tệp .xlsx mẫu) ---------- */
router.get('/import/info', (req, res) => {
    res.status(200).json({ success: true, categories: categories(), today: today(), max_rows: MAX_IMPORT_ROWS });
});

/* ---------- POST /api/inventory/import/preview { rows:[{row, code, name, category, quantity, location, received_date, source, description, specs, usage_note}] } ---------- */
router.post('/import/preview', (req, res) => {
    try {
        const rows = readRows(req, res); if (!rows) return;
        const data = checkImportRows(rows);
        const count = (a) => data.filter(r => r.action === a).length;
        res.status(200).json({ success: true, data, summary: { total: data.length, create: count('create'), restock: count('restock'), invalid: count('invalid') } });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- POST /api/inventory/import/commit { file_name, rows } — ghi các dòng hợp lệ trong MỘT giao dịch; dòng lỗi bị bỏ qua ---------- */
router.post('/import/commit', (req, res) => {
    try {
        const rows = readRows(req, res); if (!rows) return;
        const checked = checkImportRows(rows);
        const good = checked.filter(r => r.action !== 'invalid');
        if (!good.length) return fail(res, 400, 'Không có dòng hợp lệ nào để nhập.');

        const adminId = req.session.user.id;
        const batch = db.transaction(() => {
            const b = db.prepare('INSERT INTO stock_in_batches (file_name, total_rows, created_by) VALUES (?, ?, ?)')
                .run(clean(req.body.file_name, 200) || null, checked.length, adminId);
            const batchId = b.lastInsertRowid;
            const insEq = db.prepare(`
                INSERT INTO equipment (code, name, category, total_quantity, available_quantity, status, location, description, specs, usage_notes, managed_by)
                VALUES (?, ?, ?, ?, ?, 'available', ?, ?, ?, ?, ?)`);
            const addQty = db.prepare('UPDATE equipment SET total_quantity = total_quantity + ?, available_quantity = available_quantity + ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?');
            const insIn = db.prepare('INSERT INTO equipment_stock_in (equipment_id, quantity, received_date, source, created_by, batch_id) VALUES (?, ?, ?, ?, ?, ?)');
            let created = 0, restock = 0;
            for (const r of good) {
                let eid;
                if (r.action === 'create') {
                    eid = insEq.run(r.code, r.name, r.category, r.quantity, r.quantity, r.location, r.description || null, r.specs || null, r.usage_note || null, adminId).lastInsertRowid;
                    created++;
                } else {
                    eid = r.existing.id;
                    addQty.run(r.quantity, r.quantity, eid);
                    restock++;
                }
                insIn.run(eid, r.quantity, r.received_date, r.source || null, adminId, batchId);
            }
            db.prepare('UPDATE stock_in_batches SET created_count = ?, restock_count = ?, skipped_count = ? WHERE id = ?')
                .run(created, restock, checked.length - good.length, batchId);
            return { id: batchId, created, restock };
        })();

        res.status(201).json({
            success: true,
            batch: { id: batch.id, code: formatCode('LN', batch.id), created: batch.created, restock: batch.restock, skipped: checked.length - good.length },
            results: checked.map(r => ({ row: r.row, code: r.code, name: r.name || (r.existing && r.existing.name) || '', action: r.action, quantity: r.quantity, issues: r.issues }))
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- GET /api/inventory/:id — chi tiết ---------- */
router.get('/:id', (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const row = db.prepare(`SELECT * FROM (${VIEW}) WHERE id = ?`).get(id);
        if (!row) return fail(res, 404, 'Không tìm thấy thiết bị');

        const handler = row.managed_by ? (db.prepare('SELECT full_name FROM users WHERE id = ?').get(row.managed_by) || {}).full_name : null;
        const lastIn = db.prepare(`
            SELECT id, quantity, received_date FROM equipment_stock_in WHERE equipment_id = ? ORDER BY received_date DESC, id DESC LIMIT 1
        `).get(id);

        // Lịch sử gần nhất: nhập kho · duyệt · bàn giao · nhận trả · sự cố
        const ev = [];
        db.prepare('SELECT id, quantity, received_date FROM equipment_stock_in WHERE equipment_id = ?').all(id)
            .forEach(r => ev.push({ date: r.received_date, ts: r.received_date + ' 12:00:00', code: formatCode('NK', r.id), text: `Nhập kho ${r.quantity} thiết bị` }));
        db.prepare(`
            SELECT br.ticket_code, i.quantity, i.delivered_qty, i.returned_qty,
                   br.handled_at, br.handed_at, br.returned_at, br.status
            FROM borrow_request_items i JOIN borrow_requests br ON br.id = i.request_id WHERE i.equipment_id = ?
        `).all(id).forEach(r => {
            const d = (t) => db.prepare("SELECT date(?, 'localtime') AS d").get(t).d;
            if (r.handled_at && r.status !== 'rejected') ev.push({ date: d(r.handled_at), ts: r.handled_at, code: r.ticket_code, text: `Duyệt ${r.quantity} thiết bị` });
            if (r.handed_at) ev.push({ date: d(r.handed_at), ts: r.handed_at, code: r.ticket_code, text: `Bàn giao ${r.delivered_qty ?? 0} thiết bị` });
            if (r.returned_at) ev.push({ date: d(r.returned_at), ts: r.returned_at, code: r.ticket_code, text: `Nhận trả ${r.returned_qty ?? 0} thiết bị` });
        });
        db.prepare("SELECT id, kind, quantity, created_at, date(created_at, 'localtime') AS d FROM equipment_incidents WHERE equipment_id = ?").all(id)
            .forEach(r => ev.push({ date: r.d, ts: r.created_at, code: formatCode('SC', r.id), text: r.kind === 'damaged' ? 'Tiếp nhận báo hỏng' : `Ghi nhận thiếu ${r.quantity} thiết bị` }));
        db.prepare("SELECT school_year, quantity, date(created_at, 'localtime') AS d, created_at FROM inventory_year_openings WHERE equipment_id = ?").all(id)
            .forEach(r => ev.push({ date: r.d, ts: r.created_at, code: 'KT-' + r.school_year, text: `Kế thừa ${r.quantity} thiết bị sang năm học ${r.school_year.replace('-', '–')}` }));
        ev.sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0));

        res.status(200).json({ success: true, data: {
            ...present(row),
            handler: handler || '',
            last_stock_in: lastIn ? { date: lastIn.received_date, quantity: lastIn.quantity, code: formatCode('NK', lastIn.id) } : null,
            history: ev.slice(0, 5).map(({ date, code, text }) => ({ date, code, text }))
        } });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- PUT /api/inventory/:id — chỉnh sửa thông tin (không sửa số lượng) { name, location, description, specs, usage_note? } ---------- */
router.put('/:id', (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Yêu cầu không hợp lệ');
        if (!db.prepare('SELECT 1 FROM equipment WHERE id = ?').get(id)) return fail(res, 404, 'Không tìm thấy thiết bị');

        const b = req.body || {};
        const name = clean(b.name, 120);
        if (!name) return fail(res, 400, 'Nhập tên thiết bị.');
        // usage_note không gửi lên → giữ nguyên giá trị cũ (tương thích form chưa có ô này)
        // usage_note không gửi lên → giữ nguyên giá trị cũ (tương thích form chưa có ô này)
        const sets = ['name = ?', 'location = ?', 'description = ?', 'specs = ?'];
        const args = [name, clean(b.location, 120) || null, clean(b.description, 1000) || null, clean(b.specs, 1000) || null];
        if (b.usage_note !== undefined) { sets.push('usage_notes = ?'); args.push(clean(b.usage_note, 1000) || null); }
        const sql = 'UPDATE equipment SET ' + sets.join(', ') + ' WHERE id = ?';
        db.prepare(sql).run(...args, id);
        res.status(200).json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* Xóa tệp ảnh cũ trên đĩa — chỉ khi đường dẫn đúng dạng do hệ thống tự lưu (chặn đường dẫn lạ) */
function removeImageFile(url) {
    const m = /^\/uploads\/equipment\/([a-f0-9]+\.(?:png|jpg))$/.exec(String(url || ''));
    if (m) fs.unlink(path.join(UPLOAD_DIR, m[1]), () => {});
}

/* ---------- PUT /api/inventory/:id/image  { image: dataURL } — tải lên / thay ảnh minh họa của thiết bị ---------- */
router.put('/:id/image', (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const row = db.prepare('SELECT image FROM equipment WHERE id = ?').get(id);
        if (!row) return fail(res, 404, 'Không tìm thấy thiết bị');
        const saved = saveImage(req.body && req.body.image);
        if (saved.error) return fail(res, 400, saved.error);
        try {
            db.prepare('UPDATE equipment SET image = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(saved.url, id);
        } catch (e) { fs.unlink(saved.file, () => {}); throw e; }   // không để lại ảnh mồ côi khi lưu DB thất bại
        removeImageFile(row.image);
        res.status(200).json({ success: true, image: saved.url });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- DELETE /api/inventory/:id/image — gỡ ảnh minh họa ---------- */
router.delete('/:id/image', (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const row = db.prepare('SELECT image FROM equipment WHERE id = ?').get(id);
        if (!row) return fail(res, 404, 'Không tìm thấy thiết bị');
        db.prepare('UPDATE equipment SET image = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(id);
        removeImageFile(row.image);
        res.status(200).json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;
