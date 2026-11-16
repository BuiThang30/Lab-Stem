const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');
const { notifyAdmins, formatCode, safe } = require('../db/notify');
const { PERIODS, SESSIONS } = require('../db/periods');

router.use(isAuthenticated);

const validDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
    && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const now = () => db.prepare("SELECT date('now', '+7 hours') AS date, time('now', '+7 hours') AS time").get();

/* Tổ / nhóm chuyên môn được chọn khi đặt phòng dạy nhóm */
const SUBJECT_GROUPS = ['Ngữ văn', 'Khoa học xã hội', 'Ngoại ngữ', 'Toán – Tin học', 'Khoa học tự nhiên', 'Nghệ thuật – Thể chất', 'Khác'];

/* GET /api/bookings/status — trạng thái trực tiếp (mọi vai trò đã đăng nhập, xem được mọi lúc mọi nơi):
 *  rooms: từng phòng đang học (in_use) hay trống (free) + buổi hiện tại / buổi kế tiếp
 *  equipment: tồn kho từng thiết bị đang cho mượn (còn / hết hàng) */
router.get('/status', (req, res) => {
    try {
        const t = now(), hm = t.time.slice(0, 5);
        const cols = `rb.id, rb.usage_date, substr(rb.start_time, 1, 5) AS start, substr(rb.end_time, 1, 5) AS end,
            rb.class_name, rb.lesson_name, rb.purpose, rb.subject_group, rb.attendees, u.full_name AS teacher`;
        const cur = db.prepare(`SELECT ${cols} FROM room_bookings rb JOIN users u ON u.id = rb.teacher_id
            WHERE rb.room_id = ? AND rb.status = 'approved' AND rb.usage_date = ? AND rb.start_time <= ? AND rb.end_time > ? ORDER BY rb.start_time LIMIT 1`);
        const nxt = db.prepare(`SELECT ${cols} FROM room_bookings rb JOIN users u ON u.id = rb.teacher_id
            WHERE rb.room_id = ? AND rb.status = 'approved' AND (rb.usage_date || ' ' || rb.start_time) > ?
            ORDER BY rb.usage_date, rb.start_time LIMIT 1`);
        const rooms = db.prepare("SELECT id, name, capacity FROM rooms WHERE status = 'active' ORDER BY id").all().map(r => {
            const current = cur.get(r.id, t.date, hm, hm) || null;
            const next = nxt.get(r.id, `${t.date} ${hm}`) || null;
            return { ...r, state: current ? 'in_use' : 'free', current, next };
        });
        const equipment = db.prepare(`SELECT id, code, name, category, available_quantity AS available, total_quantity AS total, status
            FROM equipment WHERE status NOT IN ('maintenance', 'inactive', 'retired', 'broken') ORDER BY name`).all();
        res.json({ success: true, now: { date: t.date, time: hm }, rooms, equipment,
            summary: { types: equipment.length, in_stock: equipment.filter(e => e.available > 0).length, out_of_stock: equipment.filter(e => e.available <= 0).length } });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Lỗi Server' });
    }
});

router.get('/rooms', (req, res) => {
    res.json({ success: true, data: db.prepare("SELECT id, name, capacity FROM rooms WHERE status = 'active' ORDER BY id").all() });
});

// Khung tiết học (sáng 5 tiết từ 07:00, chiều 4 tiết từ 13:30) cho form đặt phòng / lịch dạy
router.get('/groups', (req, res) => res.json({ success: true, data: SUBJECT_GROUPS }));

router.get('/periods', (req, res) => {
    res.json({ success: true, periods: PERIODS, sessions: SESSIONS });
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
                   rb.lesson_name, rb.class_name, rb.purpose, rb.subject_group, rb.attendees, rb.status, u.full_name AS teacher_name,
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
        const { room_id, usage_date, start_time, end_time, is_class_schedule, class_name, lesson_name, purpose, subject_group, attendees } = req.body;

        // Chỉ cần ngày + tiết: lớp / bài dạy / mục đích đều tùy chọn. Có nhập lớp dạy thì buổi học được công bố cho lớp đó.
        const isClass = (is_class_schedule === true || is_class_schedule === 1 || is_class_schedule === 'true') && typeof class_name === 'string' && class_name.trim() !== '';
        const current = now();
        if (!['number', 'string'].includes(typeof room_id) || !Number.isSafeInteger(Number(room_id)) || !db.prepare("SELECT id FROM rooms WHERE id = ? AND status = 'active'").get(Number(room_id))) {
            return fail(res, 400, 'Vui lòng chọn phòng đang hoạt động.');
        }
        if (!validDate(usage_date) || usage_date < current.date) return fail(res, 400, 'Ngày sử dụng phải từ hôm nay.');
        const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
        if (typeof start_time !== 'string' || typeof end_time !== 'string' || !timePattern.test(start_time) || !timePattern.test(end_time) || start_time >= end_time) {
            return fail(res, 400, 'Giờ kết thúc phải sau giờ bắt đầu.');
        }
        // Chỉ nhận theo khung tiết của trường: bắt đầu đúng giờ vào tiết, kết thúc đúng giờ ra tiết, cùng một buổi (sáng 5 tiết từ 07:00 · chiều 4 tiết từ 13:30)
        const pFrom = PERIODS.find(p => p.start === start_time), pTo = PERIODS.find(p => p.end === end_time);
        if (!pFrom || !pTo || pFrom.session !== pTo.session || pTo.no < pFrom.no) {
            return fail(res, 400, 'Vui lòng chọn theo tiết học (sáng 5 tiết từ 07:00, chiều 4 tiết từ 13:30), trong cùng một buổi.');
        }
        if (usage_date === current.date && start_time <= current.time.slice(0, 5)) return fail(res, 400, 'Giờ bắt đầu đã qua.');
        const purposeText = (typeof purpose === 'string' && purpose.trim()) ? purpose.trim() : 'Dạy học tại phòng STEM';
        if (purposeText.length > 2000) return fail(res, 400, 'Mục đích sử dụng tối đa 2.000 ký tự.');
        const lessonText = (typeof lesson_name === 'string' && lesson_name.trim()) ? lesson_name.trim() : 'Buổi học STEM';
        if (isClass && (class_name.length > 50 || lessonText.length > 200)) {
            return fail(res, 400, 'Lớp dạy tối đa 50 ký tự và tên bài dạy tối đa 200 ký tự.');
        }
        let group = null, people = null;
        if (subject_group !== undefined && subject_group !== null && subject_group !== '') {
            if (!SUBJECT_GROUPS.includes(subject_group)) return fail(res, 400, 'Tổ / nhóm chuyên môn không hợp lệ.');
            group = subject_group;
        }
        if (attendees !== undefined && attendees !== null && attendees !== '') {
            const n = Number(attendees), cap = db.prepare('SELECT capacity FROM rooms WHERE id = ?').get(Number(room_id)).capacity;
            if (!Number.isInteger(n) || n < 1 || n > 500) return fail(res, 400, 'Số học sinh tham gia không hợp lệ.');
            if (cap && n > cap) return fail(res, 400, `Phòng chỉ chứa tối đa ${cap} người. Hãy giảm số học sinh hoặc chia nhóm.`);
            people = n;
        }
        const conflict = db.prepare(`SELECT id FROM room_bookings WHERE room_id = ? AND usage_date = ?
            AND start_time < ? AND end_time > ?
            AND (status IN ('approved', 'finished') OR (teacher_id = ? AND status = 'pending'))`).get(room_id, usage_date, end_time, start_time, teacher_id);
        if (conflict) return fail(res, 409, 'Khung giờ này đã được xác nhận hoặc bạn đã gửi yêu cầu trùng lịch. Vui lòng chọn giờ khác.');
        const final_class = isClass ? class_name.trim() : null;
        const final_lesson = isClass ? lessonText : null;

        const result = db.prepare(`
            INSERT INTO room_bookings (room_id, teacher_id, usage_date, start_time, end_time, is_class_schedule, class_name, lesson_name, purpose, subject_group, attendees) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(room_id, teacher_id, usage_date, start_time, end_time, isClass ? 1 : 0, final_class, final_lesson, purposeText, group, people);

        // Thông báo hệ thống cho admin
        safe(() => {
            const room = db.prepare('SELECT name FROM rooms WHERE id = ?').get(room_id);
            notifyAdmins({
                title: 'Có yêu cầu đặt phòng mới',
                content: `${formatCode('PD', result.lastInsertRowid)} · ${req.session.user.full_name}${group ? ' (' + group + ')' : ''} · ${room ? room.name : 'Phòng'}${people ? ' · ' + people + ' học sinh' : ''}.`,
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
