const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');
const { notifyAdmins, formatCode, safe } = require('../db/notify');

router.use(isAuthenticated);

const validDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
    && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const now = () => db.prepare("SELECT date('now', '+7 hours') AS date, time('now', '+7 hours') AS time").get();

router.get('/rooms', (req, res) => {
    res.json({ success: true, data: db.prepare("SELECT id, name, capacity FROM rooms WHERE status = 'active' ORDER BY id").all() });
});

router.get('/mine', checkRole('teacher'), (req, res) => {
    const rows = db.prepare(`SELECT rb.*, r.name AS room_name FROM room_bookings rb
        JOIN rooms r ON r.id = rb.room_id WHERE teacher_id = ? ORDER BY usage_date DESC, start_time DESC`).all(req.session.user.id);
    res.json({ success: true, data: rows });
});

router.get('/schedule', (req, res) => {
    try {
        const { start_date, end_date, room_id } = req.query;
        if (room_id !== undefined && room_id !== '' && (typeof room_id !== 'string'
            || !/^\d+$/.test(room_id) || !Number.isSafeInteger(Number(room_id)) || Number(room_id) < 1)) {
            return fail(res, 400, 'Mã phòng không hợp lệ.');
        }
        if (!validDate(start_date) || !validDate(end_date) || start_date > end_date
            || Date.parse(end_date) - Date.parse(start_date) > 93 * 86400000) {
            return fail(res, 400, 'Khoảng ngày không hợp lệ (tối đa 93 ngày).');
        }
        let query = `
            SELECT rb.id, rb.room_id, rb.teacher_id, rb.usage_date, rb.start_time, rb.end_time,
                   rb.lesson_name, rb.class_name, rb.purpose, rb.status, u.full_name AS teacher_name,
                   r.name AS room_name
            FROM room_bookings rb 
            JOIN users u ON rb.teacher_id = u.id 
            JOIN rooms r ON rb.room_id = r.id
            WHERE rb.usage_date BETWEEN ? AND ?
              AND (rb.status IN ('approved', 'finished') OR (rb.teacher_id = ? AND rb.status = 'pending'))
        `;
        const params = [start_date, end_date, req.session.user.id];

        if (room_id) {
            query += ` AND rb.room_id = ?`;
            params.push(room_id);
        }
        query += ` ORDER BY rb.usage_date ASC, rb.start_time ASC`;

        const schedule = db.prepare(query).all(...params);
        res.status(200).json({ success: true, data: schedule });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

router.post('/', checkRole('teacher'), (req, res) => {
    try {
        const teacher_id = req.session.user.id;
        const { room_id, usage_date, start_time, end_time, is_class_schedule, class_name, lesson_name, purpose } = req.body;

        const isClass = (is_class_schedule === true || is_class_schedule === 1 || is_class_schedule === 'true');
        const current = now();
        if (!['number', 'string'].includes(typeof room_id) || !Number.isSafeInteger(Number(room_id)) || !db.prepare("SELECT id FROM rooms WHERE id = ? AND status = 'active'").get(Number(room_id))) {
            return fail(res, 400, 'Vui lòng chọn phòng đang hoạt động.');
        }
        if (!validDate(usage_date) || usage_date < current.date) return fail(res, 400, 'Ngày sử dụng phải từ hôm nay.');
        const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
        if (typeof start_time !== 'string' || typeof end_time !== 'string' || !timePattern.test(start_time) || !timePattern.test(end_time) || start_time >= end_time) {
            return fail(res, 400, 'Giờ kết thúc phải sau giờ bắt đầu.');
        }
        if (usage_date === current.date && start_time <= current.time.slice(0, 5)) return fail(res, 400, 'Giờ bắt đầu đã qua.');
        if (typeof purpose !== 'string' || !purpose.trim() || purpose.length > 2000) return fail(res, 400, 'Nhập mục đích sử dụng (tối đa 2.000 ký tự).');
        if (isClass && (typeof class_name !== 'string' || !class_name.trim() || class_name.length > 50
            || typeof lesson_name !== 'string' || !lesson_name.trim() || lesson_name.length > 200)) {
            return fail(res, 400, 'Nhập lớp dạy (tối đa 50 ký tự) và tên bài dạy (tối đa 200 ký tự).');
        }
        const conflict = db.prepare(`SELECT id FROM room_bookings WHERE room_id = ? AND usage_date = ?
            AND start_time < ? AND end_time > ?
            AND (status IN ('approved', 'finished') OR (teacher_id = ? AND status = 'pending'))`).get(room_id, usage_date, end_time, start_time, teacher_id);
        if (conflict) return fail(res, 409, 'Khung giờ này đã được xác nhận hoặc bạn đã gửi yêu cầu trùng lịch. Vui lòng chọn giờ khác.');
        const final_class = isClass ? class_name.trim() : null;
        const final_lesson = isClass ? lesson_name.trim() : null;

        const result = db.prepare(`
            INSERT INTO room_bookings (room_id, teacher_id, usage_date, start_time, end_time, is_class_schedule, class_name, lesson_name, purpose) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(room_id, teacher_id, usage_date, start_time, end_time, isClass ? 1 : 0, final_class, final_lesson, purpose.trim());

        // Thông báo hệ thống cho admin
        safe(() => {
            const room = db.prepare('SELECT name FROM rooms WHERE id = ?').get(room_id);
            notifyAdmins({
                title: 'Có yêu cầu đặt phòng mới',
                content: `${formatCode('PD', result.lastInsertRowid)} · ${req.session.user.full_name} · ${room ? room.name : 'Phòng'}.`,
                category: 'Yêu cầu',
                link: `/admin/request-detail?type=room&id=${result.lastInsertRowid}`
            });
        });

        res.status(201).json({ success: true, booking_id: result.lastInsertRowid });
    } catch (error) {
        res.status(500).json({ success: false, error: error.message });
    }
});

module.exports = router;
