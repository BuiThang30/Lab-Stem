const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');
const { formatCode } = require('../db/notify');
const { sendAttachment } = require('../db/attachment');

// Chỉ Admin được xử lý sự cố & bảo dưỡng
router.use(isAuthenticated, checkRole('admin'));

const PAGE_SIZE = 10;
const FILTERS = ['open', 'new', 'processing', 'resolved', 'all'];
const STATUSES = ['new', 'processing', 'resolved'];
const KINDS = ['equipment', 'room', 'maintenance'];

const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));

/* Gộp 3 nguồn về cùng một dạng thẻ:
   equipment   = sự cố thiết bị (SC-xxxx) — mở khi nhận trả thiếu / hỏng
   room        = sự cố phòng (SP-xxxx)    — mở khi bàn giao / nhận trả phòng
   maintenance = bảo dưỡng định kỳ (BD-xxxx) */
function loadAll() {
    const items = [];

    db.prepare(`
        SELECT ei.*, e.name AS equipment_name, e.code AS equipment_code, br.ticket_code, u.full_name AS reporter,
               date(ei.created_at, 'localtime') AS reported_on, date(ei.resolved_at, 'localtime') AS resolved_on
        FROM equipment_incidents ei
        JOIN equipment e ON e.id = ei.equipment_id
        LEFT JOIN borrow_requests br ON br.id = ei.borrow_id
        LEFT JOIN users u ON u.id = br.user_id
    `).all().forEach((r) => items.push({
        kind: 'equipment', id: r.id, code: formatCode('SC', r.id), status: r.status,
        title: r.title || `${r.equipment_name} ${r.kind === 'damaged' ? 'hỏng' : 'thiếu'} · ${r.quantity} thiết bị`,
        ref: [formatCode('SC', r.id), r.equipment_code, r.ticket_code].filter(Boolean).join(' · '),
        subject: r.equipment_name, reporter: r.reporter || '', reported_on: r.reported_on,
        note: r.note || '', result: r.result || '', next_check: r.next_check || '', resolved_on: r.resolved_on || '',
        attachment_name: r.attachment_name || '',
        quantity: r.quantity,
        // chỉ thiết bị hỏng mới ảnh hưởng số lượng kho; thiết bị thiếu vẫn nằm trong phiếu đang mượn
        stock: r.kind === 'damaged', created_at: r.created_at
    }));

    db.prepare(`
        SELECT ri.*, r.name AS room_name, u.full_name AS reporter,
               date(ri.created_at, 'localtime') AS reported_on, date(ri.resolved_at, 'localtime') AS resolved_on
        FROM room_incidents ri
        JOIN rooms r ON r.id = ri.room_id
        LEFT JOIN users u ON u.id = ri.created_by
    `).all().forEach((r) => items.push({
        kind: 'room', id: r.id, code: formatCode('SP', r.id), status: r.status,
        title: `${r.category} · ${r.room_name}`,
        ref: [formatCode('SP', r.id), r.room_name, formatCode('PD', r.booking_id)].join(' · '),
        subject: r.room_name, reporter: r.reporter || '', reported_on: r.reported_on,
        note: r.description || '', result: r.result || '', next_check: r.next_check || '', resolved_on: r.resolved_on || '',
        quantity: 0, stock: false, created_at: r.created_at
    }));

    db.prepare(`
        SELECT m.*, date(m.created_at, 'localtime') AS reported_on, date(m.resolved_at, 'localtime') AS resolved_on
        FROM equipment_maintenance m
    `).all().forEach((r) => items.push({
        kind: 'maintenance', id: r.id, code: formatCode('BD', r.id), status: r.status,
        title: r.title,
        ref: [formatCode('BD', r.id), r.location, `${r.equipment_count || 0} thiết bị`].filter(Boolean).join(' · '),
        subject: r.title, reporter: '', reported_on: r.reported_on,
        note: '', due_date: r.due_date, result: r.result || '', next_check: r.next_check || '', resolved_on: r.resolved_on || '',
        quantity: r.equipment_count || 0, stock: false, created_at: r.created_at
    }));

    items.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id));
    return items;
}

/* ---------- GET /api/issues/equipment/:id/attachment — tệp học sinh đính kèm khi báo sự cố ---------- */
router.get('/equipment/:id/attachment', (req, res) => {
    const r = db.prepare('SELECT attachment_name, attachment_data FROM equipment_incidents WHERE id = ?').get(Number(req.params.id));
    if (!r || !r.attachment_data) return fail(res, 404, 'Sự cố không có tệp đính kèm.');
    sendAttachment(res, r.attachment_name, r.attachment_data);
});

/* ---------- GET /api/issues?filter=open|new|processing|resolved|all&q=&page= ---------- */
router.get('/', (req, res) => {
    try {
        const filter = FILTERS.includes(req.query.filter) ? req.query.filter : 'open';
        const q = clean(req.query.q, 80).toLowerCase();
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);

        const all = loadAll();
        const counts = {
            new: all.filter((i) => i.status === 'new').length,
            processing: all.filter((i) => i.status === 'processing').length,
            resolved: all.filter((i) => i.status === 'resolved').length
        };
        counts.open = counts.new + counts.processing;

        const rows = all.filter((i) => {
            if (filter === 'open' ? i.status === 'resolved' : filter !== 'all' && i.status !== filter) return false;
            return !q || `${i.ref} ${i.title} ${i.subject}`.toLowerCase().includes(q);
        });
        const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
        const cur = Math.min(page, pages);
        const data = rows.slice((cur - 1) * PAGE_SIZE, cur * PAGE_SIZE).map(({ created_at, ...rest }) => rest);
        res.status(200).json({ success: true, counts, data, total: rows.length, page: cur, pages });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- PUT /api/issues/:kind/:id — tiếp nhận / cập nhật / giải quyết
   { status: new|processing|resolved, result, next_check?, stopped_count? }
   Khi giải quyết sự cố thiết bị hỏng: (số hỏng − stopped_count) thiết bị quay lại khả dụng,
   stopped_count thiết bị không dùng lại được sẽ bị loại khỏi tổng số lượng kho. ---------- */
router.put('/:kind/:id', (req, res) => {
    try {
        const { kind } = req.params;
        const id = Number(req.params.id);
        if (!KINDS.includes(kind) || !Number.isInteger(id) || id <= 0) return fail(res, 400, 'Yêu cầu không hợp lệ');

        const b = req.body || {};
        const status = String(b.status || '');
        const result = clean(b.result, 1000);
        const nextCheck = clean(b.next_check, 10);
        if (!STATUSES.includes(status)) return fail(res, 400, 'Chọn trạng thái xử lý.');
        if (!result) return fail(res, 400, 'Nhập kết quả kiểm tra / hướng xử lý.');
        if (nextCheck && !isDate(nextCheck)) return fail(res, 400, 'Lịch kiểm tra tiếp theo không hợp lệ.');

        const table = { equipment: 'equipment_incidents', room: 'room_incidents', maintenance: 'equipment_maintenance' }[kind];
        const out = db.transaction(() => {
            const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
            if (!row) return { code: 404, message: 'Không tìm thấy sự cố này.' };
            if (row.status === 'resolved') return { code: 409, message: 'Sự cố này đã được giải quyết, không thể sửa lại.' };

            const resolving = status === 'resolved';
            if (kind === 'equipment' && resolving && row.kind === 'damaged') {
                const stopped = b.stopped_count === undefined || b.stopped_count === '' ? 0 : Number(b.stopped_count);
                if (!Number.isInteger(stopped) || stopped < 0 || stopped > row.quantity) {
                    return { code: 400, message: `Số thiết bị ngừng cho mượn phải từ 0 đến ${row.quantity}.` };
                }
                const back = row.quantity - stopped;
                const eq = db.prepare('SELECT total_quantity, available_quantity FROM equipment WHERE id = ?').get(row.equipment_id);
                if (eq) {
                    const total = eq.total_quantity - stopped;
                    const available = eq.available_quantity + back;
                    if (total < 0 || available > total) return { code: 409, message: 'Số lượng kho không khớp. Kiểm tra lại số thiết bị trước khi giải quyết.' };
                    db.prepare('UPDATE equipment SET total_quantity = ?, available_quantity = ? WHERE id = ?').run(total, available, row.equipment_id);
                }
            }

            db.prepare(`
                UPDATE ${table}
                SET status = ?, result = ?, next_check = ?, resolved_at = ${resolving ? 'CURRENT_TIMESTAMP' : 'NULL'}
                WHERE id = ?
            `).run(status, result, nextCheck || null, id);
            return { ok: true };
        })();

        if (!out.ok) return fail(res, out.code, out.message);
        res.status(200).json({ success: true, status });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- POST /api/issues/maintenance — lên lịch bảo dưỡng { title, location, equipment_count, due_date } ---------- */
router.post('/maintenance', (req, res) => {
    try {
        const b = req.body || {};
        const title = clean(b.title, 150);
        const location = clean(b.location, 120);
        const count = b.equipment_count === undefined || b.equipment_count === '' ? 0 : Number(b.equipment_count);
        const due = clean(b.due_date, 10);
        if (!title) return fail(res, 400, 'Nhập nội dung bảo dưỡng.');
        if (!Number.isInteger(count) || count < 0 || count > 9999) return fail(res, 400, 'Số thiết bị không hợp lệ.');
        if (!isDate(due)) return fail(res, 400, 'Chọn ngày đến hạn.');
        const r = db.prepare(`
            INSERT INTO equipment_maintenance (title, location, equipment_count, due_date, created_by) VALUES (?, ?, ?, ?, ?)
        `).run(title, location || null, count, due, req.session.user.id);
        res.status(201).json({ success: true, id: r.lastInsertRowid, code: formatCode('BD', r.lastInsertRowid) });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;
