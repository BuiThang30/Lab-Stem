const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');

// Chỉ Admin xem lịch phòng tổng
router.use(isAuthenticated, checkRole('admin'));

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAYS = ['THỨ HAI', 'THỨ BA', 'THỨ TƯ', 'THỨ NĂM', 'THỨ SÁU', 'THỨ BẢY', 'CHỦ NHẬT'];
const today = () => db.prepare("SELECT date('now', 'localtime') AS d").get().d;

// Tính theo UTC trên chuỗi ngày để không bị lệch múi giờ
const addDays = (ymd, n) => {
    const t = new Date(ymd + 'T00:00:00Z');
    t.setUTCDate(t.getUTCDate() + n);
    return t.toISOString().slice(0, 10);
};
const mondayOf = (ymd) => addDays(ymd, -((new Date(ymd + 'T00:00:00Z').getUTCDay() + 6) % 7));
const validDate = (s) => DATE_RE.test(s) && !isNaN(new Date(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;

/* ---------- GET /api/schedule?date=YYYY-MM-DD&room_id=  — lịch ĐÃ XÁC NHẬN của 1 tuần chứa `date` ---------- */
router.get('/', (req, res) => {
    try {
        const date = validDate(String(req.query.date || '')) ? req.query.date : today();
        const start = mondayOf(date);
        const end = addDays(start, 6);

        const rooms = db.prepare("SELECT id, name FROM rooms WHERE status = 'active' ORDER BY id").all();
        const wanted = Number(req.query.room_id);
        const room = rooms.find(r => r.id === wanted) || rooms[0] || null;

        let events = [];
        if (room) {
            events = db.prepare(`
                SELECT rb.id, rb.usage_date, rb.start_time, rb.end_time, rb.lesson_name, rb.purpose,
                       rb.class_name, rb.status, rb.handed_at, u.full_name AS teacher
                FROM room_bookings rb JOIN users u ON u.id = rb.teacher_id
                WHERE rb.room_id = ? AND rb.usage_date BETWEEN ? AND ?
                  AND rb.status IN ('approved', 'finished')
                ORDER BY rb.usage_date, rb.start_time
            `).all(room.id, start, end).map(e => ({
                id: e.id,
                date: e.usage_date,
                start: String(e.start_time).slice(0, 5),
                end: String(e.end_time).slice(0, 5),
                title: e.lesson_name || e.purpose || 'Sử dụng phòng',
                class_name: e.class_name || '',
                teacher: e.teacher,
                status: e.status === 'finished' ? 'finished' : e.handed_at ? 'in_use' : 'confirmed'
            }));
        }

        // Mỗi khung giờ (bắt đầu–kết thúc) khác nhau là một hàng, sắp theo giờ bắt đầu
        const seen = new Set();
        const slots = [];
        events.forEach(e => {
            const k = e.start + '-' + e.end;
            if (!seen.has(k)) { seen.add(k); slots.push({ start: e.start, end: e.end }); }
        });
        slots.sort((a, b) => (a.start + a.end < b.start + b.end ? -1 : 1));

        const days = DAYS.map((label, i) => {
            const d = addDays(start, i);
            return { date: d, label, short: `${d.slice(8, 10)}/${d.slice(5, 7)}` };
        });

        res.status(200).json({
            success: true,
            week: { start, end, today: today(), days },
            rooms, room_id: room ? room.id : null,
            slots, events
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;
