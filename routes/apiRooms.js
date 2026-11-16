/* ===== /api/admin/rooms — Admin thêm / sửa / ngừng hoạt động / xóa phòng STEM ===== */
const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');

router.use(isAuthenticated, checkRole('admin'));

const fail = (res, status, message, code) => res.status(status).json({ success: false, message, ...(code ? { code } : {}) });
const cleanName = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
const nowVn = () => db.prepare("SELECT date('now', '+7 hours') AS d, time('now', '+7 hours') AS t").get();

/* Số buổi sắp tới (chờ duyệt / đã xác nhận, chưa diễn ra) và tổng số buổi đã từng đặt của phòng */
const stats = (id) => {
    const n = nowVn();
    const upcoming = db.prepare(`SELECT COUNT(*) AS c FROM room_bookings WHERE room_id = ? AND status IN ('pending', 'approved')
        AND (usage_date > ? OR (usage_date = ? AND end_time > ?))`).get(id, n.d, n.d, n.t).c;
    const total = db.prepare('SELECT COUNT(*) AS c FROM room_bookings WHERE room_id = ?').get(id).c;
    return { upcoming, total };
};
const readCapacity = (v) => {
    if (v === undefined || v === null || v === '') return { value: null };
    const n = Number(v);
    if (!Number.isInteger(n) || n < 1 || n > 500) return { error: 'Sức chứa phải là số nguyên từ 1 đến 500.' };
    return { value: n };
};

/* GET /api/admin/rooms — tất cả phòng (kể cả đã ngừng hoạt động) */
router.get('/', (req, res) => {
    try {
        const rooms = db.prepare('SELECT id, name, capacity, status FROM rooms ORDER BY id').all()
            .map((r) => ({ ...r, ...stats(r.id) }));
        res.json({ success: true, data: rooms });
    } catch (e) { console.error('[rooms]', e.message); fail(res, 500, 'Lỗi Server'); }
});

/* POST /api/admin/rooms { name, capacity? } */
router.post('/', (req, res) => {
    try {
        const name = cleanName(req.body && req.body.name);
        if (!name || name.length > 100) return fail(res, 400, 'Nhập tên phòng (tối đa 100 ký tự).');
        const cap = readCapacity(req.body && req.body.capacity);
        if (cap.error) return fail(res, 400, cap.error);
        if (db.prepare('SELECT 1 FROM rooms WHERE lower(name) = lower(?)').get(name)) return fail(res, 409, 'Đã có phòng trùng tên này.', 'NAME_TAKEN');
        const r = db.prepare("INSERT INTO rooms (name, capacity, status) VALUES (?, ?, 'active')").run(name, cap.value);
        res.status(201).json({ success: true, data: { id: r.lastInsertRowid, name, capacity: cap.value, status: 'active' } });
    } catch (e) { console.error('[rooms]', e.message); fail(res, 500, 'Lỗi Server'); }
});

/* PUT /api/admin/rooms/:id { name?, capacity?, status?: 'active'|'inactive' } */
router.put('/:id', (req, res) => {
    try {
        const id = Number(req.params.id);
        const room = Number.isInteger(id) ? db.prepare('SELECT * FROM rooms WHERE id = ?').get(id) : null;
        if (!room) return fail(res, 404, 'Không tìm thấy phòng.');
        const b = req.body || {};
        let name = room.name, capacity = room.capacity, status = room.status || 'active';
        if (b.name !== undefined) {
            name = cleanName(b.name);
            if (!name || name.length > 100) return fail(res, 400, 'Nhập tên phòng (tối đa 100 ký tự).');
            if (db.prepare('SELECT 1 FROM rooms WHERE lower(name) = lower(?) AND id <> ?').get(name, id)) return fail(res, 409, 'Đã có phòng trùng tên này.', 'NAME_TAKEN');
        }
        if (b.capacity !== undefined) {
            const cap = readCapacity(b.capacity);
            if (cap.error) return fail(res, 400, cap.error);
            capacity = cap.value;
        }
        if (b.status !== undefined) {
            if (!['active', 'inactive'].includes(b.status)) return fail(res, 400, 'Trạng thái không hợp lệ.');
            status = b.status;
            if (status === 'inactive' && room.status !== 'inactive') {
                const s = stats(id);
                if (s.upcoming > 0) return fail(res, 409, `Phòng còn ${s.upcoming} buổi sắp tới (chờ duyệt / đã xác nhận). Hãy xử lý các buổi này trước khi ngừng hoạt động.`, 'HAS_UPCOMING');
            }
        }
        db.prepare('UPDATE rooms SET name = ?, capacity = ?, status = ? WHERE id = ?').run(name, capacity, status, id);
        res.json({ success: true, data: { id, name, capacity, status } });
    } catch (e) { console.error('[rooms]', e.message); fail(res, 500, 'Lỗi Server'); }
});

/* DELETE /api/admin/rooms/:id — chỉ xóa hẳn khi phòng chưa từng có buổi đặt nào; đã có lịch sử thì dùng "Ngừng hoạt động" */
router.delete('/:id', (req, res) => {
    try {
        const id = Number(req.params.id);
        const room = Number.isInteger(id) ? db.prepare('SELECT id, name FROM rooms WHERE id = ?').get(id) : null;
        if (!room) return fail(res, 404, 'Không tìm thấy phòng.');
        const s = stats(id);
        if (s.upcoming > 0) return fail(res, 409, `Phòng còn ${s.upcoming} buổi sắp tới (chờ duyệt / đã xác nhận). Hãy xử lý các buổi này trước.`, 'HAS_UPCOMING');
        if (s.total > 0) return fail(res, 409, 'Phòng đã có lịch sử sử dụng nên không xóa hẳn được (để giữ số liệu báo cáo). Hãy chọn "Ngừng hoạt động".', 'HAS_HISTORY');
        db.transaction(() => {
            db.prepare('DELETE FROM room_incidents WHERE room_id = ?').run(id);
            db.prepare('UPDATE activity_logs SET room_id = NULL WHERE room_id = ?').run(id);
            db.prepare('DELETE FROM rooms WHERE id = ?').run(id);
        })();
        res.json({ success: true });
    } catch (e) { console.error('[rooms]', e.message); fail(res, 500, 'Lỗi Server'); }
});

module.exports = router;
