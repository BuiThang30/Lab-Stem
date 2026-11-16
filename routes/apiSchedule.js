const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');
const { PERIODS, SESSIONS, periodsOverlapping } = require('../db/periods');
const { notifyUser, formatCode, safe } = require('../db/notify');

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
                       rb.class_name, rb.status, rb.handed_at, rb.teacher_id, u.full_name AS teacher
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
                teacher: e.teacher, teacher_id: e.teacher_id, room_id: room.id, lesson_name: e.lesson_name || '', purpose: e.purpose || '',
                editable: e.status === 'approved' && !e.handed_at && `${e.usage_date} ${String(e.end_time).slice(0, 5)}` > `${today()} ${nowHm()}`,
                status: e.status === 'finished' ? 'finished' : e.handed_at ? 'in_use' : 'confirmed'
            }));
        }

        // Lưới cố định theo tiết: sáng 5 tiết (từ 07:00), chiều 4 tiết (từ 13:30).
        // Mỗi buổi đặt phòng gắn vào các tiết mà khung giờ của nó chạm tới (period_from..period_to, là chỉ số trong `periods`).
        // Buổi nằm hoàn toàn ngoài các tiết (vd. 18:00–20:00) được gom vào các hàng "Ngoài giờ học" như trước.
        const seen = new Set();
        const extra = [];
        events.forEach(e => {
            const hit = periodsOverlapping(e.start, e.end).map(p => PERIODS.indexOf(p));
            if (hit.length) {
                e.period_from = hit[0];
                e.period_to = hit[hit.length - 1];
            } else {
                e.period_from = e.period_to = -1;
                const k = e.start + '-' + e.end;
                if (!seen.has(k)) { seen.add(k); extra.push({ start: e.start, end: e.end }); }
            }
        });
        extra.sort((a, b) => (a.start + a.end < b.start + b.end ? -1 : 1));

        const days = DAYS.map((label, i) => {
            const d = addDays(start, i);
            return { date: d, label, short: `${d.slice(8, 10)}/${d.slice(5, 7)}` };
        });

        res.status(200).json({
            success: true,
            week: { start, end, today: today(), days },
            rooms, room_id: room ? room.id : null,
            periods: PERIODS, sessions: SESSIONS.map(s => ({ key: s.key, label: s.label })), extra, events
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

const nowHm = () => db.prepare("SELECT strftime('%H:%M', 'now', 'localtime') AS t").get().t;

/* =====================================================================================
   ADMIN SẮP XẾP PHÒNG TRỰC TIẾP — xếp thẳng một buổi vào lịch cho giáo viên (không qua bước gửi yêu cầu/duyệt),
   đổi ngày/tiết/phòng, hoặc hủy. Mọi thay đổi đều báo cho giáo viên.
   ===================================================================================== */
const HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const clean = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const vn = (ymd) => ymd.split('-').reverse().join('/');

/* Khung giờ: gửi lên theo tiết (session + from_no + to_no) hoặc giờ tự nhập (start_time + end_time) */
function readSlot(b) {
    if (b.session && b.from_no) {
        const inSession = PERIODS.filter(p => p.session === b.session);
        const from = inSession.find(p => p.no === Number(b.from_no));
        const to = inSession.find(p => p.no === Number(b.to_no || b.from_no));
        if (!from || !to || to.no < from.no) return { error: 'Chọn tiết bắt đầu và tiết kết thúc hợp lệ (cùng một buổi).' };
        return { start: from.start, end: to.end };
    }
    const start = clean(b.start_time, 5), end = clean(b.end_time, 5);
    if (!HM_RE.test(start) || !HM_RE.test(end)) return { error: 'Chọn tiết hoặc nhập giờ bắt đầu/kết thúc hợp lệ.' };
    if (end <= start) return { error: 'Giờ kết thúc phải sau giờ bắt đầu.' };
    return { start, end };
}

const slotConflict = (roomId, date, start, end, exceptId = 0) => db.prepare(`
    SELECT rb.id, rb.start_time, rb.end_time, u.full_name FROM room_bookings rb JOIN users u ON u.id = rb.teacher_id
    WHERE rb.room_id = ? AND rb.usage_date = ? AND rb.start_time < ? AND rb.end_time > ? AND rb.status IN ('approved', 'finished') AND rb.id != ?
`).get(roomId, date, end, start, exceptId);

const conflictMsg = (c) => `Phòng đã có lịch của ${c.full_name} (${String(c.start_time).slice(0, 5)}–${String(c.end_time).slice(0, 5)}) trong khung giờ này. Chọn tiết hoặc phòng khác.`;

/* GET /api/schedule/options — danh sách phòng, giáo viên, khung tiết cho form sắp xếp */
router.get('/options', (req, res) => {
    res.status(200).json({
        success: true,
        rooms: db.prepare("SELECT id, name FROM rooms WHERE status = 'active' ORDER BY id").all(),
        teachers: db.prepare("SELECT id, full_name, code FROM users WHERE role = 'teacher' AND COALESCE(status, 'active') = 'active' ORDER BY full_name COLLATE NOCASE").all(),
        periods: PERIODS, sessions: SESSIONS.map(s => ({ key: s.key, label: s.label, count: s.count }))
    });
});

/* POST /api/schedule/arrange { room_id, teacher_id, usage_date, session+from_no+to_no | start_time+end_time, class_name, lesson_name, purpose } */
router.post('/arrange', (req, res) => {
    try {
        const b = req.body || {};
        const roomId = Number(b.room_id), teacherId = Number(b.teacher_id), date = String(b.usage_date || '');
        if (!db.prepare("SELECT 1 FROM rooms WHERE id = ? AND status = 'active'").get(roomId)) return fail(res, 400, 'Chọn phòng hợp lệ.');
        const teacher = db.prepare("SELECT id, full_name FROM users WHERE id = ? AND role = 'teacher' AND COALESCE(status, 'active') = 'active'").get(teacherId);
        if (!teacher) return fail(res, 400, 'Chọn giáo viên hợp lệ.');
        if (!validDate(date)) return fail(res, 400, 'Chọn ngày hợp lệ.');
        if (date < today()) return fail(res, 400, 'Không thể sắp xếp vào ngày đã qua.');
        const slot = readSlot(b); if (slot.error) return fail(res, 400, slot.error);
        if (date === today() && slot.start <= nowHm()) return fail(res, 400, 'Giờ bắt đầu đã qua.');
        const cls = clean(b.class_name, 50), lesson = clean(b.lesson_name, 200);
        const purpose = clean(b.purpose, 2000) || lesson || (cls ? `Dạy lớp ${cls}` : '');
        if (!purpose) return fail(res, 400, 'Nhập lớp/bài dạy hoặc mục đích sử dụng.');
        const c = slotConflict(roomId, date, slot.start, slot.end);
        if (c) return fail(res, 409, conflictMsg(c));

        const adminId = req.session.user.id;
        const r = db.prepare(`
            INSERT INTO room_bookings (room_id, teacher_id, usage_date, start_time, end_time, is_class_schedule, class_name, lesson_name, purpose,
                                       status, admin_note, handled_at, handled_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', 'Quản trị viên sắp xếp trực tiếp', CURRENT_TIMESTAMP, ?)
        `).run(roomId, teacherId, date, slot.start, slot.end, cls ? 1 : 0, cls || null, lesson || null, purpose, adminId);
        const room = db.prepare('SELECT name FROM rooms WHERE id = ?').get(roomId);
        safe(() => notifyUser(teacherId, {
            title: 'Quản trị viên đã xếp lịch phòng cho bạn',
            content: `${formatCode('PD', r.lastInsertRowid)} · ${room.name} · ${vn(date)} ${slot.start}–${slot.end}${cls ? ' · lớp ' + cls : ''}`,
            category: 'Lịch dạy', link: '/teacher/schedule'
        }));
        res.status(201).json({ success: true, id: r.lastInsertRowid, code: formatCode('PD', r.lastInsertRowid) });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* Buổi còn sửa/hủy được: đã xác nhận, chưa bàn giao phòng, chưa kết thúc */
function editable(id) {
    const b = db.prepare(`SELECT rb.*, rm.name AS room_name FROM room_bookings rb JOIN rooms rm ON rm.id = rb.room_id WHERE rb.id = ?`).get(id);
    if (!b) return { status: 404, message: 'Không tìm thấy buổi dùng phòng này.' };
    if (b.status !== 'approved') return { status: 409, message: 'Chỉ sửa hoặc hủy được buổi đang ở trạng thái đã xác nhận.' };
    if (b.handed_at) return { status: 409, message: 'Phòng đã bàn giao cho giáo viên, không thể thay đổi.' };
    if (`${b.usage_date} ${String(b.end_time).slice(0, 5)}` <= `${today()} ${nowHm()}`) return { status: 409, message: 'Buổi này đã kết thúc.' };
    return { b };
}

/* PUT /api/schedule/arrange/:id { room_id?, usage_date, session+from_no+to_no | start_time+end_time, class_name?, lesson_name? } — đổi ngày / tiết / phòng */
router.put('/arrange/:id', (req, res) => {
    try {
        const id = Number(req.params.id);
        const e = editable(id); if (e.status) return fail(res, e.status, e.message);
        const old = e.b, body = req.body || {};
        const roomId = body.room_id ? Number(body.room_id) : old.room_id;
        const room = db.prepare("SELECT id, name FROM rooms WHERE id = ? AND status = 'active'").get(roomId);
        if (!room) return fail(res, 400, 'Chọn phòng hợp lệ.');
        const date = String(body.usage_date || old.usage_date);
        if (!validDate(date)) return fail(res, 400, 'Chọn ngày hợp lệ.');
        if (date < today()) return fail(res, 400, 'Không thể chuyển sang ngày đã qua.');
        const slot = (body.session || body.start_time) ? readSlot(body) : { start: String(old.start_time).slice(0, 5), end: String(old.end_time).slice(0, 5) };
        if (slot.error) return fail(res, 400, slot.error);
        if (date === today() && slot.start <= nowHm()) return fail(res, 400, 'Giờ bắt đầu đã qua.');
        const c = slotConflict(roomId, date, slot.start, slot.end, id);
        if (c) return fail(res, 409, conflictMsg(c));

        const cls = body.class_name !== undefined ? clean(body.class_name, 50) : old.class_name || '';
        const lesson = body.lesson_name !== undefined ? clean(body.lesson_name, 200) : old.lesson_name || '';
        db.prepare(`UPDATE room_bookings SET room_id = ?, usage_date = ?, start_time = ?, end_time = ?, class_name = ?, lesson_name = ?,
                    is_class_schedule = ?, admin_note = ? WHERE id = ?`)
            .run(roomId, date, slot.start, slot.end, cls || null, lesson || null, cls ? 1 : 0, 'Quản trị viên điều chỉnh lịch', id);
        safe(() => notifyUser(old.teacher_id, {
            title: 'Quản trị viên đã điều chỉnh lịch phòng của bạn',
            content: `${formatCode('PD', id)} · từ ${old.room_name} ${vn(old.usage_date)} ${String(old.start_time).slice(0, 5)}–${String(old.end_time).slice(0, 5)} sang ${room.name} ${vn(date)} ${slot.start}–${slot.end}`,
            category: 'Lịch dạy', link: '/teacher/schedule'
        }));
        res.status(200).json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* POST /api/schedule/arrange/:id/cancel { reason } */
router.post('/arrange/:id/cancel', (req, res) => {
    try {
        const id = Number(req.params.id);
        const reason = clean((req.body || {}).reason, 500);
        if (!reason) return fail(res, 400, 'Nhập lý do hủy lịch.');
        const e = editable(id); if (e.status) return fail(res, e.status, e.message);
        const old = e.b;
        db.prepare("UPDATE room_bookings SET status = 'cancelled', cancel_reason = ?, cancelled_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'approved'").run(reason, id);
        safe(() => notifyUser(old.teacher_id, {
            title: 'Quản trị viên đã hủy lịch phòng của bạn',
            content: `${formatCode('PD', id)} · ${old.room_name} · ${vn(old.usage_date)} ${String(old.start_time).slice(0, 5)}–${String(old.end_time).slice(0, 5)}. Lý do: ${reason}`,
            category: 'Lịch dạy', link: '/teacher/schedule'
        }));
        res.status(200).json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- GET /api/schedule/periods — khung tiết học (cho các trang cần hiển thị giờ ↔ tiết) ---------- */
router.get('/periods', (req, res) => {
    res.status(200).json({ success: true, periods: PERIODS, sessions: SESSIONS.map(s => ({ key: s.key, label: s.label, start: s.start, count: s.count })) });
});

module.exports = router;
