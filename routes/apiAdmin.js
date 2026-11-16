const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');
const { formatCode } = require('../db/notify');

// Chỉ cho phép Admin truy cập
router.use(isAuthenticated, checkRole('admin'));

/* GET /api/admin/contact/:id — nội dung đầy đủ tin nhắn "Liên hệ quản lý phòng" của giáo viên (hiện trong popup) */
const CONTACT_TOPICS = { room: 'Đặt / sử dụng phòng', equipment: 'Thiết bị & mượn trả', material: 'Tài liệu', incident: 'Sự cố', other: 'Khác' };
router.get('/contact/:id', (req, res) => {
    try {
        const id = Number(req.params.id);
        const m = Number.isInteger(id) ? db.prepare(`
            SELECT c.id, c.topic, c.subject, c.message, c.created_at, u.full_name, u.phone, u.email, u.code
            FROM contact_messages c JOIN users u ON u.id = c.user_id WHERE c.id = ?`).get(id) : null;
        if (!m) return res.status(404).json({ success: false, message: 'Không tìm thấy tin nhắn.' });
        res.status(200).json({ success: true, data: { ...m, topic_label: CONTACT_TOPICS[m.topic] || m.topic } });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Lỗi Server' });
    }
});

router.get('/dashboard', (req, res) => {
    try {
        const pendingBorrow = db.prepare("SELECT COUNT(*) AS c FROM borrow_requests WHERE status = 'pending'").get().c;
        const pendingRooms = db.prepare("SELECT COUNT(*) AS c FROM room_bookings WHERE status = 'pending'").get().c;
        const pendingRequests = pendingBorrow + pendingRooms;

        const pendingHandoffs = db.prepare("SELECT COUNT(*) AS c FROM borrow_requests WHERE status = 'approved'").get().c;
        const borrowing = db.prepare("SELECT COUNT(*) AS c FROM borrow_requests WHERE status = 'borrowing'").get().c;
        
        // Sự cố đang mở: sự cố thiết bị + sự cố phòng + lịch bảo dưỡng chưa xử lý xong
        const count = (table) => db.prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE status <> 'resolved'`).get().c;
        const issues = count('equipment_incidents') + count('room_incidents') + count('equipment_maintenance');

        const overdue = db.prepare(`
            SELECT COUNT(*) AS c FROM borrow_requests
            WHERE status IN ('borrowing', 'overdue') AND expected_return_date < date('now', 'localtime')
        `).get().c;

        // Yêu cầu mới nhất = các yêu cầu CHỜ DUYỆT (phiếu mượn thiết bị + đặt phòng),
        // cùng nguồn và cùng cách hiển thị với tab "Chờ duyệt" ở trang Yêu cầu, để hai trang luôn khớp nhau.
        // `id` + `type` ('equipment' | 'room') để nút "Xem yêu cầu" trỏ đúng phiếu.
        const borrowRows = db.prepare(`
            SELECT br.id, 'equipment' AS type, br.ticket_code, br.expected_return_date, br.status, br.created_at,
                   br.borrow_date AS date_from, br.expected_return_date AS date_to,
                   u.full_name, u.role, u.class_name,
                   (SELECT e.name FROM borrow_request_items i JOIN equipment e ON e.id = i.equipment_id
                     WHERE i.request_id = br.id ORDER BY e.name LIMIT 1) AS first_item,
                   (SELECT COUNT(*) FROM borrow_request_items WHERE request_id = br.id) AS item_count
            FROM borrow_requests br
            JOIN users u ON br.user_id = u.id
            WHERE br.status = 'pending'
            ORDER BY br.created_at DESC, br.id DESC
            LIMIT 5
        `).all().map(({ first_item, item_count, ...r }) => ({
            ...r,
            content: [first_item || 'Thiết bị', item_count > 1 ? `+${item_count - 1} thiết bị` : ''].filter(Boolean).join(' ')
        }));
        const roomRows = db.prepare(`
            SELECT rb.id, 'room' AS type, rb.usage_date AS expected_return_date, rb.status, rb.created_at,
                   rb.usage_date AS date_from, NULL AS date_to, rb.start_time, rb.end_time, r.name AS content,
                   u.full_name, u.role, u.class_name
            FROM room_bookings rb
            JOIN rooms r ON r.id = rb.room_id
            JOIN users u ON rb.teacher_id = u.id
            WHERE rb.status = 'pending'
            ORDER BY rb.created_at DESC, rb.id DESC
            LIMIT 5
        `).all().map(r => ({ ...r, ticket_code: formatCode('PD', r.id) }));

        const latestRequests = [...borrowRows, ...roomRows]
            .sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id))
            .slice(0, 5);

        res.status(200).json({
            success: true,
            stats: {
                pendingRequests,
                pendingBorrow,
                pendingRooms,
                pendingHandoffs,
                borrowing,
                overdue,
                issues
            },
            latestRequests
        });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Lỗi khi lấy dữ liệu Dashboard', error: error.message });
    }
});

module.exports = router;
