const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');
const { notifyUser, formatCode, safe } = require('../db/notify');

// Chỉ Admin được xem / xử lý yêu cầu
router.use(isAuthenticated, checkRole('admin'));

const TYPES = ['equipment', 'room'];
const clean = (v, max) => String(v ?? '').trim().slice(0, max);

/* ---------- Truy vấn dùng chung ---------- */
function getBorrow(id) {
    const r = db.prepare(`
        SELECT br.*, u.full_name, u.role, u.class_name
        FROM borrow_requests br JOIN users u ON u.id = br.user_id
        WHERE br.id = ?
    `).get(id);
    if (!r) return null;
    r.items = db.prepare(`
        SELECT e.id AS equipment_id, e.name, e.status AS equipment_status, i.quantity AS requested, e.available_quantity AS available
        FROM borrow_request_items i JOIN equipment e ON e.id = i.equipment_id
        WHERE i.request_id = ?
    `).all(id);
    return r;
}

function getRoom(id) {
    return db.prepare(`
        SELECT rb.*, r.name AS room_name, r.status AS room_status, u.full_name, u.role, u.class_name AS user_class
        FROM room_bookings rb
        JOIN rooms r ON r.id = rb.room_id
        JOIN users u ON u.id = rb.teacher_id
        WHERE rb.id = ?
    `).get(id);
}

// Các lịch ĐÃ DUYỆT trùng phòng + trùng khung giờ
function roomConflicts(b) {
    return db.prepare(`
        SELECT rb.id, rb.start_time, rb.end_time, u.full_name
        FROM room_bookings rb JOIN users u ON u.id = rb.teacher_id
        WHERE rb.room_id = ? AND rb.usage_date = ? AND rb.status IN ('approved', 'finished')
          AND rb.id <> ? AND rb.start_time < ? AND rb.end_time > ?
    `).all(b.room_id, b.usage_date, b.id, b.end_time, b.start_time);
}

/* ---------- GET /api/requests?tab=pending|processed&type=all|equipment|room&q= ---------- */
router.get('/', (req, res) => {
    try {
        const tab = req.query.tab === 'processed' ? 'processed' : 'pending';
        const type = TYPES.includes(req.query.type) ? req.query.type : 'all';
        const q = clean(req.query.q, 100).toLowerCase();
        const cond = tab === 'pending' ? "= 'pending'" : "<> 'pending'";

        let rows = [];

        if (type !== 'room') {
            const list = db.prepare(`
                SELECT br.id, br.ticket_code, br.status, br.borrow_date, br.expected_return_date, br.created_at,
                       u.full_name, u.role, u.class_name,
                       (SELECT e.name FROM borrow_request_items i JOIN equipment e ON e.id = i.equipment_id
                         WHERE i.request_id = br.id ORDER BY e.name LIMIT 1) AS first_item,
                       (SELECT COUNT(*) FROM borrow_request_items WHERE request_id = br.id) AS item_count
                FROM borrow_requests br JOIN users u ON u.id = br.user_id
                WHERE br.status ${cond}
            `).all();
            list.forEach(r => rows.push({
                type: 'equipment', id: r.id, code: r.ticket_code, status: r.status,
                full_name: r.full_name, role: r.role, class_name: r.class_name,
                content: [r.first_item || 'Thiết bị', r.item_count > 1 ? `+${r.item_count - 1} thiết bị` : ''].filter(Boolean).join(' '),
                date_from: r.borrow_date, date_to: r.expected_return_date,
                created_at: r.created_at
            }));
        }

        if (type !== 'equipment') {
            const list = db.prepare(`
                SELECT rb.id, rb.status, rb.usage_date, rb.start_time, rb.end_time, rb.created_at,
                       r.name AS room_name, u.full_name, u.role, u.class_name
                FROM room_bookings rb
                JOIN rooms r ON r.id = rb.room_id
                JOIN users u ON u.id = rb.teacher_id
                WHERE rb.status ${cond}
            `).all();
            list.forEach(r => rows.push({
                type: 'room', id: r.id, code: formatCode('PD', r.id), status: r.status,
                full_name: r.full_name, role: r.role, class_name: r.class_name,
                content: r.room_name,
                date_from: r.usage_date, date_to: null, start_time: r.start_time, end_time: r.end_time,
                created_at: r.created_at
            }));
        }

        if (q) {
            rows = rows.filter(r => [r.code, r.full_name, r.class_name, r.content]
                .some(v => String(v || '').toLowerCase().includes(q)));
        }

        // Cả hai tab: yêu cầu cũ nhất xếp trước, mới nhất xếp sau
        rows.sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id - b.id));

        const pendingCount =
            db.prepare("SELECT COUNT(*) AS c FROM borrow_requests WHERE status = 'pending'").get().c +
            db.prepare("SELECT COUNT(*) AS c FROM room_bookings WHERE status = 'pending'").get().c;

        res.status(200).json({ success: true, data: rows, pendingCount });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- GET /api/requests/:type/:id — chi tiết ---------- */
router.get('/:type/:id', (req, res) => {
    try {
        const { type } = req.params;
        const id = Number(req.params.id);
        if (!TYPES.includes(type) || !Number.isInteger(id)) {
            return res.status(400).json({ success: false, message: 'Yêu cầu không hợp lệ' });
        }

        if (type === 'equipment') {
            const r = getBorrow(id);
            if (!r) return res.status(404).json({ success: false, message: 'Không tìm thấy yêu cầu' });
            return res.status(200).json({ success: true, data: {
                type, id, code: r.ticket_code, status: r.status,
                full_name: r.full_name, role: r.role, class_name: r.class_name,
                created_at: r.created_at, purpose: r.purpose,
                borrow_date: r.borrow_date, expected_return_date: r.expected_return_date,
                items: r.items.map(i => ({ ...i, enough: i.requested <= i.available })),
                note: r.note, admin_note: r.admin_note, reject_reason: r.reject_reason, handled_at: r.handled_at
            }});
        }

        const b = getRoom(id);
        if (!b) return res.status(404).json({ success: false, message: 'Không tìm thấy yêu cầu' });
        res.status(200).json({ success: true, data: {
            type, id, code: formatCode('PD', id), status: b.status,
            full_name: b.full_name, role: b.role, class_name: b.user_class,
            created_at: b.created_at, purpose: b.purpose,
            usage_date: b.usage_date, start_time: b.start_time, end_time: b.end_time,
            room_name: b.room_name,
            is_class_schedule: !!b.is_class_schedule, class_name_booked: b.class_name, lesson_name: b.lesson_name,
            attachment_name: b.attachment_name, subject_group: b.subject_group, attendees: b.attendees,
            conflicts: b.status === 'pending' ? roomConflicts(b) : [],
            admin_note: b.admin_note, reject_reason: b.reject_reason, handled_at: b.handled_at
        }});
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- PUT /api/requests/:type/:id/approve  { note } ---------- */
/* ---------- PUT /api/requests/:type/:id/reject   { reason } ---------- */
function handle(action) {
    return (req, res) => {
        try {
            const { type } = req.params;
            const id = Number(req.params.id);
            if (!TYPES.includes(type) || !Number.isInteger(id)) {
                return res.status(400).json({ success: false, message: 'Yêu cầu không hợp lệ' });
            }

            const approve = action === 'approve';
            const note = clean(req.body.note, 500);
            const reason = clean(req.body.reason, 500);
            if (!approve && !reason) {
                return res.status(400).json({ success: false, message: 'Vui lòng nhập lý do từ chối.' });
            }

            const adminId = req.session.user.id;
            const newStatus = approve ? 'approved' : 'rejected';
            const label = approve ? 'đã được duyệt' : 'bị từ chối';
            const detail = approve ? note : reason;

            if (type === 'equipment') {
                const r = getBorrow(id);
                if (!r) return res.status(404).json({ success: false, message: 'Không tìm thấy yêu cầu' });
                if (r.status !== 'pending') return res.status(409).json({ success: false, message: 'Yêu cầu đã được xử lý.' });
                if (approve) {
                    const unavailable = r.items.find(i => ['maintenance', 'inactive', 'retired', 'broken'].includes(i.equipment_status));
                    if (unavailable) return res.status(409).json({ success: false, message: `Thiết bị đã ngừng cho mượn: ${unavailable.name}.` });
                    const lack = r.items.find(i => i.requested > i.available);
                    if (lack) return res.status(409).json({ success: false, message: `Không đủ số lượng khả dụng: ${lack.name}.` });
                }

                // Duyệt = giữ chỗ: trừ ngay số lượng khả dụng để người khác không mượn trùng thiết bị đã được duyệt.
                // Điều kiện available_quantity >= ? chặn hai thao tác duyệt cùng lúc; lỗi thì cả giao dịch được hoàn tác.
                const outcome = db.transaction(() => {
                    const upd = db.prepare(`
                        UPDATE borrow_requests
                        SET status = ?, admin_note = ?, reject_reason = ?, handled_at = CURRENT_TIMESTAMP, handled_by = ?,
                            stock_reserved = ?
                        WHERE id = ? AND status = 'pending'
                    `).run(newStatus, approve ? note || null : null, approve ? null : reason, adminId, approve ? 1 : 0, id);
                    if (upd.changes === 0) return { conflict: true };
                    if (approve) {
                        for (const i of r.items) {
                            const dec = db.prepare(`
                                UPDATE equipment SET available_quantity = available_quantity - ?
                                WHERE id = ? AND available_quantity >= ?
                            `).run(i.requested, i.equipment_id, i.requested);
                            if (dec.changes === 0) throw new Error(`Không đủ số lượng khả dụng: ${i.name}.`);
                        }
                    }
                    return {};
                })();
                if (outcome.conflict) return res.status(409).json({ success: false, message: 'Yêu cầu đã được xử lý.' });

                safe(() => notifyUser(r.user_id, {
                    title: `Yêu cầu mượn thiết bị ${label}`,
                    content: `${r.ticket_code}${detail ? ' · ' + detail : ''}`,
                    category: 'Yêu cầu',
                    link: ['teacher', 'admin'].includes(r.role) ? '/teacher/equipment?view=borrows' : null
                }));
                return res.status(200).json({ success: true, status: newStatus });
            }

            const b = getRoom(id);
            if (!b) return res.status(404).json({ success: false, message: 'Không tìm thấy yêu cầu' });
            if (b.status !== 'pending') return res.status(409).json({ success: false, message: 'Yêu cầu đã được xử lý.' });
            if (approve && b.room_status !== 'active') {
                return res.status(409).json({ success: false, message: 'Phòng đã ngừng hoạt động.' });
            }
            if (approve && roomConflicts(b).length) {
                return res.status(409).json({ success: false, message: 'Khung giờ này đã có lịch được xác nhận.' });
            }

            db.prepare(`
                UPDATE room_bookings
                SET status = ?, admin_note = ?, reject_reason = ?, handled_at = CURRENT_TIMESTAMP, handled_by = ?
                WHERE id = ? AND status = 'pending'
            `).run(newStatus, approve ? note || null : null, approve ? null : reason, adminId, id);

            safe(() => notifyUser(b.teacher_id, {
                title: `Yêu cầu đặt phòng ${label}`,
                content: `${formatCode('PD', id)} · ${b.room_name} · ${b.usage_date} ${b.start_time}–${b.end_time}${detail ? '. ' + detail : ''}`,
                category: 'Yêu cầu',
                link: '/teacher/schedule'
            }));
            res.status(200).json({ success: true, status: newStatus });
        } catch (error) {
            const known = /Không đủ số lượng/.test(error.message);
            res.status(known ? 409 : 500).json({ success: false, message: error.message });
        }
    };
}

router.put('/:type/:id/approve', handle('approve'));
router.put('/:type/:id/reject', handle('reject'));

module.exports = router;
