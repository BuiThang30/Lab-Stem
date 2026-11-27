const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { checkRole } = require('../middlewares/auth');
const { notifyAdmins, formatCode, safe } = require('../db/notify');

router.use(checkRole('teacher'));

const fail = (res, status, message) => res.status(status).json({ success: false, message });
const today = () => db.prepare("SELECT date('now', '+7 hours') AS d").get().d;
const validDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
    && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
const REVIEW_BASE = `SELECT rb.*, r.name AS room_name, lr.attendance, lr.content, lr.comment,
    lr.status AS review_status, lr.incident_id, lr.incident_text FROM room_bookings rb JOIN rooms r ON r.id = rb.room_id
    LEFT JOIN lesson_reviews lr ON lr.booking_id = rb.id
    WHERE rb.teacher_id = ? AND rb.is_class_schedule = 1 AND
    (rb.status = 'finished' OR (rb.status = 'approved' AND rb.usage_date || ' ' || rb.end_time <= strftime('%Y-%m-%d %H:%M', 'now', '+7 hours')))`;

router.get('/dashboard', (req, res) => {
    const id = req.session.user.id;
    const bookings = db.prepare(`SELECT rb.*, r.name AS room_name FROM room_bookings rb
        JOIN rooms r ON r.id = rb.room_id WHERE teacher_id = ? AND rb.status IN ('pending', 'approved', 'finished')
        ORDER BY usage_date, start_time`).all(id);
    const reviews = db.prepare(REVIEW_BASE + " AND COALESCE(lr.status, 'draft') != 'completed' ORDER BY rb.usage_date DESC").all(id);
    const materials = db.prepare(`SELECT m.id, m.title, m.description, m.format, m.url, m.created_at, u.full_name AS author_name,
        EXISTS(SELECT 1 FROM material_saves s WHERE s.material_id = m.id AND s.user_id = ?) AS saved
        FROM materials m JOIN users u ON u.id = m.author_id ORDER BY m.id DESC LIMIT 3`).all(id);
    res.json({ success: true, today: today(), bookings, reviews, materials });
});

router.get('/equipment', (req, res) => {
    const items = db.prepare(`SELECT id, code, name, category, description, image, specs,
        available_quantity, total_quantity, status FROM equipment ORDER BY name`).all();
    res.json({ success: true, data: items });
});

router.get('/borrows', (req, res) => {
    const rows = db.prepare('SELECT * FROM borrow_requests WHERE user_id = ? ORDER BY id DESC').all(req.session.user.id);
    const items = db.prepare(`SELECT i.*, e.name, e.code FROM borrow_request_items i
        JOIN equipment e ON e.id = i.equipment_id WHERE request_id = ?`);
    res.json({ success: true, data: rows.map(r => ({ ...r, items: items.all(r.id) })) });
});

router.post('/borrows', (req, res) => {
    const { items, purpose, expected_return_date } = req.body;
    if (!text(purpose, 2000)) return fail(res, 400, 'Nhập mục đích mượn (tối đa 2.000 ký tự).');
    if (!validDate(expected_return_date) || expected_return_date < today()) return fail(res, 400, 'Hạn trả phải từ hôm nay.');
    if (!Array.isArray(items) || !items.length || items.length > 50) return fail(res, 400, 'Chọn từ 1 đến 50 loại thiết bị.');
    const ids = new Set();
    for (const item of items) {
        if (!item || !Number.isSafeInteger(item.equipment_id) || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || ids.has(item.equipment_id)) {
            return fail(res, 400, 'Thiết bị hoặc số lượng không hợp lệ.');
        }
        ids.add(item.equipment_id);
    }
    try {
        const result = db.transaction(() => {
            for (const item of items) {
                const eq = db.prepare('SELECT * FROM equipment WHERE id = ?').get(item.equipment_id);
                if (!eq || item.quantity > eq.available_quantity || ['maintenance', 'inactive', 'retired', 'broken'].includes(eq.status)) {
                    throw new Error(`Không đủ thiết bị khả dụng: ${eq ? eq.name : item.equipment_id}. Vui lòng kiểm tra lại kho.`);
                }
            }
            const code = formatCode('PM', db.prepare('SELECT COALESCE(MAX(id), 0) + 1 AS id FROM borrow_requests').get().id);
            const row = db.prepare(`INSERT INTO borrow_requests (ticket_code, user_id, borrow_date, expected_return_date, purpose)
                VALUES (?, ?, ?, ?, ?)`).run(code, req.session.user.id, today(), expected_return_date, purpose.trim());
            const insert = db.prepare('INSERT INTO borrow_request_items (request_id, equipment_id, quantity) VALUES (?, ?, ?)');
            items.forEach(i => insert.run(row.lastInsertRowid, i.equipment_id, i.quantity));
            return { id: row.lastInsertRowid, ticket_code: code };
        })();
        safe(() => notifyAdmins({ title: 'Có yêu cầu mượn thiết bị mới', content: `${result.ticket_code} · ${req.session.user.full_name}`,
            category: 'Yêu cầu', link: `/admin/request-detail?type=equipment&id=${result.id}` }));
        res.status(201).json({ success: true, data: result });
    } catch (error) {
        fail(res, 409, error.message);
    }
});

router.get('/reviews', (req, res) => {
    res.json({ success: true, data: db.prepare(REVIEW_BASE + ' ORDER BY rb.usage_date DESC, rb.start_time DESC').all(req.session.user.id) });
});

router.put('/reviews/:id', (req, res) => {
    const booking = db.prepare(REVIEW_BASE + ' AND rb.id = ?').get(req.session.user.id, Number(req.params.id));
    if (!booking) return fail(res, 404, 'Không tìm thấy buổi học đã kết thúc của bạn.');
    if (booking.review_status === 'completed') return fail(res, 409, 'Nhận xét đã hoàn tất, không thể sửa.');
    const { attendance = '', content = '', comment = '', status, incident = '' } = req.body;
    if (!['draft', 'completed'].includes(status) || typeof attendance !== 'string' || attendance.length > 80
        || typeof content !== 'string' || content.length > 4000 || typeof comment !== 'string' || comment.length > 4000
        || typeof incident !== 'string' || incident.length > 2000) return fail(res, 400, 'Nội dung nhận xét không hợp lệ.');
    if (status === 'completed' && (!content.trim() || !comment.trim())) return fail(res, 400, 'Nhập nội dung đã thực hiện và nhận xét buổi học.');
    db.transaction(() => {
        let incidentId = booking.incident_id || null;
        if (status === 'completed' && incident.trim() && !incidentId) {
            incidentId = db.prepare(`INSERT INTO room_incidents (booking_id, room_id, category, description, created_by)
                VALUES (?, ?, 'other', ?, ?)`).run(booking.id, booking.room_id, incident.trim(), req.session.user.id).lastInsertRowid;
        }
        db.prepare(`INSERT INTO lesson_reviews (booking_id, attendance, content, comment, status, incident_id, incident_text)
            VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(booking_id) DO UPDATE SET attendance = excluded.attendance,
            content = excluded.content, comment = excluded.comment, status = excluded.status,
            incident_id = excluded.incident_id, incident_text = excluded.incident_text, updated_at = CURRENT_TIMESTAMP`)
            .run(booking.id, attendance.trim(), content.trim(), comment.trim(), status, incidentId, incident.trim());
    })();
    if (status === 'completed' && incident.trim()) safe(() => notifyAdmins({ title: 'Giáo viên báo sự cố buổi học',
        content: `${booking.room_name} · ${booking.lesson_name}`, category: 'Sự cố', link: '/admin/issues' }));
    res.json({ success: true });
});

/* ---------- Liên hệ quản lý phòng STEM ---------- */
const TOPICS = { room: 'Đặt / sử dụng phòng', equipment: 'Thiết bị & mượn trả', material: 'Tài liệu', incident: 'Sự cố', other: 'Khác' };

/* GET /api/teacher/contact — thông tin người quản lý phòng + 20 tin nhắn gần nhất của giáo viên */
router.get('/contact', (req, res) => {
    const managers = db.prepare("SELECT id, full_name, email, phone FROM users WHERE role = 'admin' ORDER BY id").all();
    const history = db.prepare('SELECT id, topic, subject, message, created_at, reply, replied_at FROM contact_messages WHERE user_id = ? ORDER BY id DESC LIMIT 20')
        .all(req.session.user.id).map(m => ({ ...m, topic_label: TOPICS[m.topic] || m.topic }));
    res.json({ success: true, managers, topics: TOPICS, history });
});

/* POST /api/teacher/contact — { topic, subject, message } → lưu lịch sử + thông báo tới mọi quản lý */
router.post('/contact', (req, res) => {
    const { topic, subject, message } = req.body;
    if (!Object.hasOwn(TOPICS, topic)) return fail(res, 400, 'Chọn chủ đề liên hệ.');
    if (!text(subject, 150)) return fail(res, 400, 'Nhập tiêu đề (tối đa 150 ký tự).');
    if (!text(message, 2000)) return fail(res, 400, 'Nhập nội dung (tối đa 2.000 ký tự).');
    const me = db.prepare('SELECT full_name, phone, email FROM users WHERE id = ?').get(req.session.user.id);
    const row = db.prepare('INSERT INTO contact_messages (user_id, topic, subject, message) VALUES (?, ?, ?, ?)')
        .run(req.session.user.id, topic, subject.trim(), message.trim());
    const reach = [me.phone, me.email].filter(Boolean).join(' · ');
    safe(() => notifyAdmins({ title: `Giáo viên liên hệ: ${subject.trim()}`,
        content: `${me.full_name}${reach ? ' (' + reach + ')' : ''} · ${TOPICS[topic]} — ${message.trim().slice(0, 300)}`, category: 'Liên hệ', link: `contact:${row.lastInsertRowid}` }));
    res.status(201).json({ success: true, id: row.lastInsertRowid });
});

module.exports = router;
