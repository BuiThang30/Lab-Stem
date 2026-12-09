const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');
const { formatCode, notifyUser } = require('../db/notify');
const { sendMail, layout, absUrl, enabled: mailEnabled } = require('../services/mailer');

// Chỉ cho phép Admin truy cập
router.use(isAuthenticated, checkRole('admin'));

/* GET /api/admin/contact/:id — nội dung đầy đủ tin nhắn "Liên hệ quản lý phòng" của giáo viên (hiện trong popup) */
const CONTACT_TOPICS = { room: 'Đặt / sử dụng phòng', equipment: 'Thiết bị & mượn trả', borrow: 'Mượn / trả thiết bị', material: 'Tài liệu', incident: 'Sự cố', other: 'Khác' };
router.get('/contact/:id', (req, res) => {
    try {
        const id = Number(req.params.id);
        const m = Number.isInteger(id) ? db.prepare(`
            SELECT c.id, c.topic, c.subject, c.message, c.created_at, c.reply, c.replied_at, u.full_name, u.phone, u.email, u.code, u.role
            FROM contact_messages c JOIN users u ON u.id = c.user_id WHERE c.id = ?`).get(id) : null;
        if (!m) return res.status(404).json({ success: false, message: 'Không tìm thấy tin nhắn.' });
        res.status(200).json({ success: true, data: { ...m, topic_label: CONTACT_TOPICS[m.topic] || m.topic } });
    } catch (error) {
        res.status(500).json({ success: false, message: 'Lỗi Server' });
    }
});

/* POST /api/admin/contact/:id/reply { message } — trả lời tin liên hệ: lưu vào lịch sử của người gửi,
 * tạo thông báo trong hệ thống và gửi email (nếu đã cấu hình MAIL_USER/MAIL_PASS và người gửi có email). */
router.post('/contact/:id/reply', (req, res) => {
    try {
        const id = Number(req.params.id);
        const reply = typeof req.body.message === 'string' ? req.body.message.trim() : '';
        if (!reply || reply.length > 2000) return res.status(400).json({ success: false, message: 'Nhập nội dung trả lời (tối đa 2.000 ký tự).' });
        const m = Number.isInteger(id) ? db.prepare(`SELECT c.id, c.user_id, c.subject, c.message, u.full_name, u.email, u.role
            FROM contact_messages c JOIN users u ON u.id = c.user_id WHERE c.id = ?`).get(id) : null;
        if (!m) return res.status(404).json({ success: false, message: 'Không tìm thấy tin nhắn.' });
        const admin = db.prepare('SELECT full_name, email FROM users WHERE id = ?').get(req.session.user.id);
        db.prepare("UPDATE contact_messages SET reply = ?, replied_at = CURRENT_TIMESTAMP, replied_by = ? WHERE id = ?").run(reply, req.session.user.id, id);
        const page = `/${m.role === 'teacher' ? 'teacher' : 'student'}/contact`;
        // Thông báo trong hệ thống (không gửi email chung; email trả lời có nội dung riêng bên dưới)
        notifyUser(m.user_id, { title: `Quản lý đã trả lời: ${m.subject}`.slice(0, 150), content: reply.slice(0, 300), category: 'Phản hồi', link: page, email: false });
        let emailed = 'no-email';
        if (!mailEnabled()) emailed = 'disabled';
        else if (db.prepare('SELECT email FROM notification_preferences WHERE user_id = ?').get(m.user_id)?.email === 0) emailed = 'opted-out';
        else if (m.email) {
            const url = absUrl(page);
            emailed = sendMail({ to: m.email, subject: `Phản hồi: ${m.subject}`, replyTo: admin && admin.email,
                text: `Xin chào ${m.full_name},\n\n${reply}\n\n---\nTin nhắn của bạn: ${m.message}${url ? '\n\nXem trong hệ thống: ' + url : ''}`,
                html: layout({ heading: `Phản hồi: ${m.subject}`, paragraphs: [`Xin chào ${m.full_name},`, reply, `— ${admin ? admin.full_name : 'Quản lý phòng STEM'}`],
                    quote: m.message, button: url ? { url, label: 'Xem trong hệ thống' } : null }) }) ? 'sent' : 'failed';
        }
        res.status(200).json({ success: true, emailed });
    } catch (error) {
        console.error('[admin/contact/reply]', error.message);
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

        // Yêu cầu chờ duyệt, cũ nhất trước (đến trước xử lý trước) = các yêu cầu CHỜ DUYỆT (phiếu mượn thiết bị + đặt phòng),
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
            ORDER BY br.created_at ASC, br.id ASC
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
            ORDER BY rb.created_at ASC, rb.id ASC
            LIMIT 5
        `).all().map(r => ({ ...r, ticket_code: formatCode('PD', r.id) }));

        const latestRequests = [...borrowRows, ...roomRows]
            .sort((a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : a.id - b.id))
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
