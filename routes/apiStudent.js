const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { checkRole } = require('../middlewares/auth');
const { notifyAdmins, formatCode, safe } = require('../db/notify');
const { parseAttachment } = require('../db/attachment');
const { suggestEquipment, fallbackSuggest, AiUnavailable } = require('../services/gemini');

router.use(checkRole('student'));

const NOW = "strftime('%Y-%m-%d %H:%M', 'now', '+7 hours')";
const SAME_CLASS = "UPPER(TRIM(rb.class_name)) = UPPER(TRIM(?))";

/* GET /api/student/dashboard
 * - sessions : buổi học SẮP TỚI của lớp mình (đã duyệt, chưa kết thúc)
 * - borrows  : phiếu của mình đang ở trạng thái approved (chờ nhận) / borrowing / overdue
 * - materials: tối đa 3 tài liệu, ưu tiên tài liệu gắn với buổi học của lớp mình */
router.get('/dashboard', (req, res) => {
    try {
        const me = db.prepare('SELECT id, full_name, class_name FROM users WHERE id = ?').get(req.session.user.id);
        if (!me) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
        const cls = me.class_name || '';
        const today = db.prepare("SELECT date('now', '+7 hours') AS d").get().d;

        const sessions = cls ? db.prepare(`
            SELECT rb.id, rb.usage_date, rb.start_time, rb.end_time, rb.lesson_name, rb.purpose, rb.class_name,
                   rb.status, rb.handed_at, r.name AS room_name, u.full_name AS teacher_name
            FROM room_bookings rb
            JOIN rooms r ON r.id = rb.room_id
            JOIN users u ON u.id = rb.teacher_id
            WHERE rb.is_class_schedule = 1 AND rb.status = 'approved' AND ${SAME_CLASS}
              AND rb.usage_date || ' ' || rb.end_time > ${NOW}
            ORDER BY rb.usage_date, rb.start_time LIMIT 20
        `).all(cls) : [];

        const itemsOf = db.prepare(`SELECT i.quantity, e.name FROM borrow_request_items i
            JOIN equipment e ON e.id = i.equipment_id WHERE i.request_id = ? ORDER BY e.name`);
        const borrows = db.prepare(`
            SELECT id, ticket_code, status, borrow_date, expected_return_date, purpose,
                   MAX(0, CAST(julianday(date('now', '+7 hours')) - julianday(expected_return_date) AS INTEGER)) AS days_overdue,
                   CAST(julianday(expected_return_date) - julianday(date('now', '+7 hours')) AS INTEGER) AS days_left
            FROM borrow_requests
            WHERE user_id = ? AND status IN ('approved', 'borrowing', 'overdue')
            ORDER BY expected_return_date, id
        `).all(me.id).map(b => ({ ...b, items: itemsOf.all(b.id) }));

        const materials = db.prepare(`
            SELECT m.id, m.title, m.description, m.format, m.url, m.created_at, u.full_name AS author_name,
                   rb.lesson_name, rb.class_name
            FROM materials m
            JOIN users u ON u.id = m.author_id
            LEFT JOIN room_bookings rb ON rb.id = m.booking_id
            WHERE m.booking_id IS NULL OR ${SAME_CLASS}
            ORDER BY (CASE WHEN m.booking_id IS NOT NULL THEN 0 ELSE 1 END), m.id DESC LIMIT 3
        `).all(cls);

        res.json({ success: true, today, user: { full_name: me.full_name, class_name: cls }, sessions, borrows, materials });
    } catch (error) {
        console.error('[student/dashboard]', error.message);
        res.status(500).json({ success: false, message: 'Lỗi Server' });
    }
});

/* GET /api/student/schedule?week=YYYY-MM-DD — lịch học TUẦN của lớp mình (chỉ buổi giáo viên đã công bố: đã duyệt / đã kết thúc)
 * week = một ngày bất kỳ trong tuần cần xem (mặc định hôm nay) → server chuẩn hóa về thứ Hai.
 * Trả về: week_start/week_end, slots (khung giờ), events, materials (tài liệu các buổi học gần nhất của lớp). */
router.get('/schedule', (req, res) => {
    try {
        const me = db.prepare('SELECT id, full_name, class_name FROM users WHERE id = ?').get(req.session.user.id);
        if (!me) return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
        const cls = me.class_name || '';
        const today = db.prepare("SELECT date('now', '+7 hours') AS d").get().d;
        const q = req.query.week;
        if (q != null && q !== '' && !(typeof q === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(q) && Number.isFinite(Date.parse(q)))) {
            return res.status(400).json({ success: false, message: 'Tuần không hợp lệ.' });
        }
        const base = new Date((q || today) + 'T00:00:00Z');
        base.setUTCDate(base.getUTCDate() - ((base.getUTCDay() + 6) % 7));       // về thứ Hai
        const start = base.toISOString().slice(0, 10);
        base.setUTCDate(base.getUTCDate() + 6);
        const end = base.toISOString().slice(0, 10);

        const events = cls ? db.prepare(`
            SELECT rb.id, rb.usage_date, substr(rb.start_time, 1, 5) AS start, substr(rb.end_time, 1, 5) AS end,
                   rb.lesson_name, rb.purpose, rb.class_name, rb.status, r.name AS room_name, u.full_name AS teacher_name
            FROM room_bookings rb
            JOIN rooms r ON r.id = rb.room_id
            JOIN users u ON u.id = rb.teacher_id
            WHERE rb.is_class_schedule = 1 AND rb.status IN ('approved', 'finished') AND ${SAME_CLASS}
              AND rb.usage_date BETWEEN ? AND ?
            ORDER BY rb.usage_date, rb.start_time
        `).all(cls, start, end) : [];

        const materials = cls ? db.prepare(`
            SELECT m.id, m.title, m.description, m.format, m.url, m.created_at, u.full_name AS author_name, rb.lesson_name, rb.class_name
            FROM materials m
            JOIN users u ON u.id = m.author_id
            JOIN room_bookings rb ON rb.id = m.booking_id
            WHERE ${SAME_CLASS}
            ORDER BY m.id DESC LIMIT 4
        `).all(cls) : [];

        res.json({ success: true, today, week_start: start, week_end: end, user: { full_name: me.full_name, class_name: cls }, events, materials });
    } catch (error) {
        console.error('[student/schedule]', error.message);
        res.status(500).json({ success: false, message: 'Lỗi Server' });
    }
});

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const BLOCKED = ['maintenance', 'inactive', 'retired', 'broken'];
const validDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
    && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;

/* GET /api/student/equipment — danh mục thiết bị trong kho */
router.get('/equipment', (req, res) => {
    const items = db.prepare(`SELECT id, code, name, category, description, specs, image,
        available_quantity, total_quantity, status FROM equipment ORDER BY name`).all();
    res.json({ success: true, data: items });
});

/* POST /api/student/equipment/suggest { idea, booking_id? } — "Báo lớp đến học phòng STEM" + AI gợi ý.
 * booking_id (tuỳ chọn) = buổi học sắp tới của CHÍNH LỚP MÌNH; tên bài/mục đích buổi học được đưa vào prompt.
 * Trả về: items (thiết bị trong kho có thể mượn), outside (vật tư học sinh tự tìm ngoài), summary, session. */
const suggestBusy = new Map();   // user_id → thời điểm gọi gần nhất (chống bấm liên tục, tốn quota AI)
router.post('/equipment/suggest', async (req, res) => {
    const idea = String((req.body && req.body.idea) || '').replace(/\s+/g, ' ').trim();
    if (idea.length < 3 || idea.length > 300) return fail(res, 400, 'Hãy mô tả ý tưởng trong 3–300 ký tự.');
    const uid = req.session.user.id, last = suggestBusy.get(uid) || 0;
    if (Date.now() - last < 5000) return fail(res, 429, 'Bạn thao tác quá nhanh. Hãy đợi vài giây rồi thử lại.');
    let session = null;
    const bid = req.body && req.body.booking_id;
    if (bid != null && bid !== '') {
        const id = Number(bid);
        const me = db.prepare('SELECT class_name FROM users WHERE id = ?').get(uid);
        const cls = (me && me.class_name) || '';
        if (Number.isInteger(id) && id > 0 && cls) {
            session = db.prepare(`SELECT rb.id, rb.usage_date, substr(rb.start_time, 1, 5) AS start, rb.lesson_name, rb.purpose, rb.class_name
                FROM room_bookings rb WHERE rb.id = ? AND rb.is_class_schedule = 1 AND rb.status = 'approved' AND ${SAME_CLASS}
                  AND rb.usage_date || ' ' || rb.end_time > ${NOW}`).get(id, cls) || null;
        }
        if (!session) return fail(res, 404, 'Không tìm thấy buổi học sắp tới của lớp bạn.');
    }
    const lesson = session ? `Lớp ${session.class_name} học phòng STEM ngày ${session.usage_date} ${session.start}. Bài: ${session.lesson_name || '—'}. Nội dung: ${session.purpose || '—'}` : '';
    try {
        suggestBusy.set(uid, Date.now());
        const inventory = db.prepare(`SELECT id, code, name, category, description, specs, available_quantity AS available
            FROM equipment WHERE status NOT IN (${BLOCKED.map(() => '?').join(',')}) ORDER BY name`).all(...BLOCKED);
        let out, fallback = false;
        try { out = await suggestEquipment(idea, inventory, lesson); }
        catch (e) { if (!(e instanceof AiUnavailable)) throw e; out = fallbackSuggest(idea, inventory); fallback = true; } // AI chưa bật / lỗi: gợi ý theo quy tắc
        const byId = new Map(db.prepare('SELECT id, code, name, status, available_quantity FROM equipment').all().map(e => [e.id, e]));
        const items = out.items.map(i => ({ ...byId.get(i.id), role: i.role, qty: i.qty }));
        res.json({ success: true, fallback, summary: out.summary, items, outside: out.outside,
            session: session && { id: session.id, lesson_name: session.lesson_name, usage_date: session.usage_date } });
    } catch (error) {
        if (error instanceof AiUnavailable) return fail(res, 503, 'Trợ lý AI chưa sẵn sàng lúc này. Bạn có thể tìm thiết bị thủ công trong danh sách kho.');
        console.error('[student/equipment/suggest]', error.message);
        fail(res, 500, 'Lỗi Server');
    }
});

const BORROW_COLS = `br.id, br.ticket_code, br.status, br.purpose, br.note, br.borrow_date, br.expected_return_date,
                   br.admin_note, br.reject_reason, br.handover_note, br.return_note,
                   date(br.created_at, '+7 hours') AS sent_date,
                   date(br.handled_at, '+7 hours') AS handled_date,
                   date(br.handed_at, '+7 hours') AS handed_date,
                   date(br.returned_at, '+7 hours') AS returned_date,
                   br.cancel_reason, date(br.cancelled_at, '+7 hours') AS cancelled_date`;
const ITEMS_SQL = `
    SELECT e.id AS equipment_id, e.code, e.name, i.quantity, i.delivered_qty, i.returned_qty
    FROM borrow_request_items i JOIN equipment e ON e.id = i.equipment_id
    WHERE i.request_id = ? ORDER BY e.name`;

/* Thêm display_status (borrowing/overdue tính theo hạn trả so với hôm nay), days_overdue, items */
function withStatus(r, today) {
    const holding = r.status === 'borrowing' || r.status === 'overdue';
    const late = holding && r.expected_return_date < today;
    const daysOverdue = late
        ? db.prepare('SELECT CAST(julianday(?) - julianday(?) AS INTEGER) AS n').get(today, r.expected_return_date).n
        : 0;
    return { ...r, display_status: late ? 'overdue' : (r.status === 'overdue' ? 'borrowing' : r.status),
        days_overdue: daysOverdue, items: db.prepare(ITEMS_SQL).all(r.id) };
}
const vnToday = () => db.prepare("SELECT date('now', '+7 hours') AS d").get().d;

/* GET /api/student/borrows — toàn bộ phiếu mượn của chính học sinh (kèm thiết bị)
 * display_status: borrowing/overdue được tính theo hạn trả so với hôm nay (giờ VN). */
router.get('/borrows', (req, res) => {
    try {
        const today = vnToday();
        const rows = db.prepare(`SELECT ${BORROW_COLS} FROM borrow_requests br
            WHERE br.user_id = ? ORDER BY br.id DESC LIMIT 200`).all(req.session.user.id);
        res.json({ success: true, today, data: rows.map(r => withStatus(r, today)) });
    } catch (error) {
        console.error('[student/borrows]', error.message);
        res.status(500).json({ success: false, message: 'Lỗi Server' });
    }
});

/* GET /api/student/borrows/:id — chi tiết 1 phiếu của chính học sinh (trang "Chi tiết phiếu mượn").
 * Thêm: lớp, giờ nhận/trả thực tế, tên quản lý duyệt / bàn giao / nhận trả, phòng nhận thiết bị. */
router.get('/borrows/:id', (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Mã phiếu không hợp lệ.');
        const row = db.prepare(`SELECT ${BORROW_COLS},
                   strftime('%Y-%m-%d %H:%M', br.handed_at, '+7 hours') AS handed_at,
                   strftime('%Y-%m-%d %H:%M', br.returned_at, '+7 hours') AS returned_at,
                   u.full_name AS borrower_name, u.class_name,
                   hu.full_name AS handled_by_name, hd.full_name AS handed_by_name, rt.full_name AS returned_by_name
            FROM borrow_requests br
            JOIN users u ON u.id = br.user_id
            LEFT JOIN users hu ON hu.id = br.handled_by
            LEFT JOIN users hd ON hd.id = br.handed_by
            LEFT JOIN users rt ON rt.id = br.returned_by
            WHERE br.id = ? AND br.user_id = ?`).get(id, req.session.user.id);
        if (!row) return fail(res, 404, 'Không tìm thấy phiếu mượn.');
        const room = db.prepare("SELECT name FROM rooms WHERE status = 'active' ORDER BY id LIMIT 1").get();
        res.json({ success: true, data: { ...withStatus(row, vnToday()), room_name: room ? room.name : 'Phòng STEM' } });
    } catch (error) {
        console.error('[student/borrows/:id]', error.message);
        res.status(500).json({ success: false, message: 'Lỗi Server' });
    }
});

/* POST /api/student/borrows/:id/cancel { reason? } — học sinh tự hủy phiếu CHƯA bàn giao (chờ duyệt / đã duyệt chờ nhận).
 * Phiếu đã duyệt đã giữ chỗ trong kho (stock_reserved = 1) nên hủy phải hoàn lại số lượng đã giữ. */
router.post('/borrows/:id/cancel', (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Mã phiếu không hợp lệ.');
    const reason = String((req.body && req.body.reason) || '').trim().slice(0, 500);
    try {
        const br = db.prepare('SELECT id, ticket_code, status FROM borrow_requests WHERE id = ? AND user_id = ?').get(id, req.session.user.id);
        if (!br) return fail(res, 404, 'Không tìm thấy phiếu mượn.');
        const done = db.transaction(() => {
            const cur = db.prepare('SELECT stock_reserved FROM borrow_requests WHERE id = ?').get(id);
            const upd = db.prepare(`UPDATE borrow_requests SET status = 'cancelled', cancel_reason = ?, cancelled_at = CURRENT_TIMESTAMP, stock_reserved = 0
                WHERE id = ? AND user_id = ? AND status IN ('pending', 'approved')`).run(reason || null, id, req.session.user.id);
            if (upd.changes && cur && cur.stock_reserved) {
                db.prepare(`UPDATE equipment SET available_quantity = available_quantity + (
                        SELECT quantity FROM borrow_request_items WHERE request_id = ? AND equipment_id = equipment.id)
                    WHERE id IN (SELECT equipment_id FROM borrow_request_items WHERE request_id = ?)`).run(id, id);
            }
            return upd;
        })();
        if (!done.changes) return fail(res, 409, 'Phiếu đã được bàn giao hoặc không còn hủy được. Hãy tải lại trang.');
        safe(() => notifyAdmins({ title: 'Học sinh đã hủy yêu cầu mượn',
            content: `${br.ticket_code} · ${req.session.user.full_name}${reason ? ' · ' + reason : ''}`,
            category: 'Yêu cầu', link: `/admin/request-detail?type=equipment&id=${id}` }));
        res.json({ success: true, data: { id, ticket_code: br.ticket_code } });
    } catch (error) {
        console.error('[student/borrows/cancel]', error.message);
        fail(res, 500, 'Không hủy được yêu cầu. Vui lòng thử lại.');
    }
});

/* POST /api/student/borrows/:id/issues { equipment_id, quantity, note, kind?: 'damaged'|'missing' (mặc định damaged), attachment?: {name, data(base64)} }
 * Học sinh báo sự cố thiết bị trong phiếu đang mượn → tạo sự cố (trạng thái "new") và báo cho quản lý. */
router.post('/borrows/:id/issues', (req, res) => {
    const id = Number(req.params.id);
    const { equipment_id, kind = 'damaged' } = req.body || {};
    const quantity = Number(req.body && req.body.quantity);
    const note = String((req.body && req.body.note) || '').trim().slice(0, 500);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Mã phiếu không hợp lệ.');
    if (!['damaged', 'missing'].includes(kind)) return fail(res, 400, 'Loại sự cố không hợp lệ.');
    if (!Number.isInteger(quantity) || quantity < 1) return fail(res, 400, 'Số lượng không hợp lệ.');
    if (!note) return fail(res, 400, 'Vui lòng mô tả sự cố.');
    let attachment;
    try { attachment = parseAttachment(req.body.attachment); } catch (e) { return fail(res, 400, e.message); }
    try {
        const br = db.prepare('SELECT id, ticket_code, status FROM borrow_requests WHERE id = ? AND user_id = ?').get(id, req.session.user.id);
        if (!br) return fail(res, 404, 'Không tìm thấy phiếu mượn.');
        if (!['borrowing', 'overdue'].includes(br.status)) return fail(res, 409, 'Chỉ báo được sự cố khi phiếu đang mượn.');
        const it = db.prepare(`SELECT i.quantity, i.delivered_qty, e.name FROM borrow_request_items i
            JOIN equipment e ON e.id = i.equipment_id WHERE i.request_id = ? AND i.equipment_id = ?`).get(id, Number(equipment_id));
        if (!it) return fail(res, 400, 'Thiết bị không thuộc phiếu này.');
        const held = it.delivered_qty != null ? it.delivered_qty : it.quantity;
        if (quantity > held) return fail(res, 400, `Số lượng vượt quá số thiết bị bạn đang mượn (${held}).`);
        const row = db.prepare(`INSERT INTO equipment_incidents (borrow_id, equipment_id, kind, quantity, note, created_by, attachment_name, attachment_data)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id, Number(equipment_id), kind, quantity, note, req.session.user.id,
            attachment ? attachment.name : null, attachment ? attachment.bytes : null);
        safe(() => notifyAdmins({ title: 'Học sinh báo sự cố thiết bị',
            content: `${br.ticket_code} · ${it.name} ${kind === 'damaged' ? 'hỏng' : 'thiếu'} × ${quantity}`,
            category: 'Sự cố', link: '/admin/issues' }));
        res.status(201).json({ success: true, data: { id: row.lastInsertRowid, code: formatCode('SC', row.lastInsertRowid) } });
    } catch (error) {
        console.error('[student/borrows/issues]', error.message);
        fail(res, 500, 'Không gửi được báo cáo. Vui lòng thử lại.');
    }
});

/* GET /api/student/schedule/:id — chi tiết 1 buổi học đã công bố của LỚP MÌNH (trang "Chi tiết buổi học").
 * Kèm tài liệu giáo viên gắn với buổi học đó. Buổi của lớp khác / chưa công bố → 404. */
router.get('/schedule/:id', (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Mã buổi học không hợp lệ.');
        const me = db.prepare('SELECT class_name FROM users WHERE id = ?').get(req.session.user.id);
        const cls = (me && me.class_name) || '';
        const ev = cls ? db.prepare(`
            SELECT rb.id, rb.usage_date, substr(rb.start_time, 1, 5) AS start, substr(rb.end_time, 1, 5) AS end,
                   rb.lesson_name, rb.purpose, rb.class_name, rb.status, r.name AS room_name, u.full_name AS teacher_name
            FROM room_bookings rb
            JOIN rooms r ON r.id = rb.room_id
            JOIN users u ON u.id = rb.teacher_id
            WHERE rb.id = ? AND rb.is_class_schedule = 1 AND rb.status IN ('approved', 'finished') AND ${SAME_CLASS}
        `).get(id, cls) : null;
        if (!ev) return fail(res, 404, 'Không tìm thấy buổi học của lớp bạn.');
        const materials = db.prepare(`
            SELECT m.id, m.title, m.description, m.format, m.url, m.created_at, u.full_name AS author_name
            FROM materials m JOIN users u ON u.id = m.author_id
            WHERE m.booking_id = ? ORDER BY m.id DESC`).all(id);
        res.json({ success: true, data: { ...ev, materials } });
    } catch (error) {
        console.error('[student/schedule/:id]', error.message);
        fail(res, 500, 'Lỗi Server');
    }
});

/* POST /api/student/borrows { items:[{equipment_id, quantity}], purpose, expected_return_date, borrow_date?, note? }
 * borrow_date = ngày nhận dự kiến (mặc định hôm nay) · note = mô tả nhu cầu.
 * Học sinh còn phiếu quá hạn thì chưa được mượn tiếp. */
router.post('/borrows', (req, res) => {
    const { items, purpose, expected_return_date } = req.body || {};
    const today = db.prepare("SELECT date('now', '+7 hours') AS d").get().d;
    const borrowDate = req.body && req.body.borrow_date != null && req.body.borrow_date !== '' ? req.body.borrow_date : today;
    const note = typeof (req.body && req.body.note) === 'string' ? req.body.note.trim() : '';
    if (typeof purpose !== 'string' || !purpose.trim() || purpose.length > 2000) return fail(res, 400, 'Nhập mục đích mượn (tối đa 2.000 ký tự).');
    if (!validDate(borrowDate) || borrowDate < today) return fail(res, 400, 'Ngày nhận dự kiến phải từ hôm nay.');
    if (!validDate(expected_return_date) || expected_return_date < today) return fail(res, 400, 'Hạn trả phải từ hôm nay.');
    if (expected_return_date < borrowDate) return fail(res, 400, 'Ngày trả dự kiến không được trước ngày nhận.');
    if (note.length > 1000) return fail(res, 400, 'Mô tả nhu cầu tối đa 1.000 ký tự.');
    if (!Array.isArray(items) || !items.length || items.length > 50) return fail(res, 400, 'Chọn từ 1 đến 50 loại thiết bị.');
    const ids = new Set();
    for (const it of items) {
        if (!it || !Number.isSafeInteger(it.equipment_id) || !Number.isSafeInteger(it.quantity) || it.quantity < 1 || ids.has(it.equipment_id)) {
            return fail(res, 400, 'Thiết bị hoặc số lượng không hợp lệ.');
        }
        ids.add(it.equipment_id);
    }
    const overdue = db.prepare(`SELECT COUNT(*) AS c FROM borrow_requests WHERE user_id = ?
        AND status IN ('borrowing', 'overdue') AND expected_return_date < ?`).get(req.session.user.id, today).c;
    if (overdue) return fail(res, 409, 'Bạn còn phiếu mượn quá hạn. Hãy trả thiết bị trước khi mượn tiếp.');
    try {
        const result = db.transaction(() => {
            for (const it of items) {
                const eq = db.prepare('SELECT * FROM equipment WHERE id = ?').get(it.equipment_id);
                if (!eq || it.quantity > eq.available_quantity || BLOCKED.includes(eq.status)) {
                    throw new Error(`Không đủ thiết bị khả dụng: ${eq ? eq.name : it.equipment_id}. Vui lòng kiểm tra lại kho.`);
                }
            }
            const code = formatCode('PM', db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS id FROM borrow_requests').get().id);
            const row = db.prepare(`INSERT INTO borrow_requests (ticket_code, user_id, borrow_date, expected_return_date, purpose, note)
                VALUES (?, ?, ?, ?, ?, ?)`).run(code, req.session.user.id, borrowDate, expected_return_date, purpose.trim(), note || null);
            const ins = db.prepare('INSERT INTO borrow_request_items (request_id, equipment_id, quantity) VALUES (?, ?, ?)');
            items.forEach(i => ins.run(row.lastInsertRowid, i.equipment_id, i.quantity));
            return { id: row.lastInsertRowid, ticket_code: code };
        })();
        safe(() => notifyAdmins({ title: 'Có yêu cầu mượn thiết bị mới', content: `${result.ticket_code} · ${req.session.user.full_name}`,
            category: 'Yêu cầu', link: `/admin/request-detail?type=equipment&id=${result.id}` }));
        res.status(201).json({ success: true, data: result });
    } catch (error) {
        fail(res, 409, error.message);
    }
});

/* ---------- Liên hệ / gửi hỗ trợ tới quản lý phòng STEM ---------- */
const CONTACT_TOPICS = { borrow: 'Mượn / trả thiết bị', room: 'Phòng & lịch học', material: 'Tài liệu', incident: 'Sự cố', other: 'Khác' };
const clean = (v, max) => { const t = typeof v === 'string' ? v.trim() : ''; return t && t.length <= max ? t : ''; };

/* GET /api/student/contact — người quản lý phòng + 20 tin nhắn gần nhất của học sinh */
router.get('/contact', (req, res) => {
    try {
        const managers = db.prepare("SELECT id, full_name, email, phone FROM users WHERE role = 'admin' ORDER BY id").all();
        const history = db.prepare('SELECT id, topic, subject, message, created_at, reply, replied_at FROM contact_messages WHERE user_id = ? ORDER BY id DESC LIMIT 20')
            .all(req.session.user.id).map(m => ({ ...m, topic_label: CONTACT_TOPICS[m.topic] || m.topic }));
        res.json({ success: true, managers, topics: CONTACT_TOPICS, history });
    } catch (e) { res.status(500).json({ success: false, message: 'Lỗi Server' }); }
});

/* POST /api/student/contact — { topic, subject, message } → lưu lịch sử + thông báo tới mọi quản lý */
router.post('/contact', (req, res) => {
    try {
        const { topic, subject, message } = req.body || {};
        const bad = (m) => res.status(400).json({ success: false, message: m });
        if (!Object.hasOwn(CONTACT_TOPICS, topic)) return bad('Chọn chủ đề liên hệ.');
        if (!clean(subject, 150)) return bad('Nhập tiêu đề (tối đa 150 ký tự).');
        if (!clean(message, 2000)) return bad('Nhập nội dung (tối đa 2.000 ký tự).');
        const me = db.prepare('SELECT full_name, class_name, phone, email FROM users WHERE id = ?').get(req.session.user.id);
        const row = db.prepare('INSERT INTO contact_messages (user_id, topic, subject, message) VALUES (?, ?, ?, ?)')
            .run(req.session.user.id, topic, subject.trim(), message.trim());
        const reach = [me.class_name && 'Lớp ' + me.class_name, me.phone, me.email].filter(Boolean).join(' · ');
        safe(() => notifyAdmins({ title: `Học sinh liên hệ: ${subject.trim()}`,
            content: `${me.full_name}${reach ? ' (' + reach + ')' : ''} · ${CONTACT_TOPICS[topic]} — ${message.trim().slice(0, 300)}`,
            category: 'Liên hệ', link: `contact:${row.lastInsertRowid}` }));
        res.status(201).json({ success: true, id: row.lastInsertRowid });
    } catch (e) { res.status(500).json({ success: false, message: 'Lỗi Server' }); }
});

module.exports = router;
