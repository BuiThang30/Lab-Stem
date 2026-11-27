const express = require('express');
const bcrypt = require('bcrypt');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated } = require('../middlewares/auth');

router.use(isAuthenticated);

router.get('/notifications', (req, res) => {
    const row = db.prepare('SELECT requests, schedule, reminders, email FROM notification_preferences WHERE user_id = ?').get(req.session.user.id);
    res.json({ success: true, data: row || { requests: 1, schedule: 1, reminders: 1, email: 1 } });
});

router.put('/notifications', (req, res) => {
    const { requests, schedule, reminders } = req.body;
    const email = req.body.email === undefined ? true : req.body.email;   // client cũ không gửi trường email: giữ mặc định bật
    if ([requests, schedule, reminders, email].some(v => typeof v !== 'boolean')) return res.status(400).json({ success: false, message: 'Tùy chọn thông báo không hợp lệ.' });
    db.prepare(`INSERT INTO notification_preferences (user_id, requests, schedule, reminders, email) VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(user_id) DO UPDATE SET requests = excluded.requests, schedule = excluded.schedule, reminders = excluded.reminders, email = excluded.email`)
        .run(req.session.user.id, Number(requests), Number(schedule), Number(reminders), Number(email));
    res.json({ success: true });
});

const ROLE_LABEL = {
    admin: 'Quản trị viên phòng STEM',
    teacher: 'Giáo viên',
    student: 'Học sinh'
};

const fail = (res, status, message) => res.status(status).json({ success: false, message });

// Lấy hồ sơ của chính mình
router.get('/', (req, res) => {
    try {
        const u = db.prepare(`
            SELECT username, role, full_name, class_name, code, id_photo, email, phone
            FROM users WHERE id = ?
        `).get(req.session.user.id);
        if (!u) return fail(res, 404, 'Không tìm thấy tài khoản.');

        res.status(200).json({ success: true, data: { ...u, role_label: ROLE_LABEL[u.role] || u.role } });
    } catch (error) {
        fail(res, 500, 'Lỗi Server');
    }
});

// Cập nhật họ tên / email / số điện thoại (không cho đổi username, role)
router.put('/', (req, res) => {
    try {
        const full_name = ['teacher', 'student'].includes(req.session.user.role) // tên do nhà trường quản lý
            ? db.prepare('SELECT full_name FROM users WHERE id = ?').get(req.session.user.id).full_name
            : String(req.body.full_name ?? '').trim();
        const email = String(req.body.email ?? '').trim();
        const phone = String(req.body.phone ?? '').trim();

        if (!full_name || full_name.length > 100) {
            return fail(res, 400, 'Họ và tên không được để trống (tối đa 100 ký tự).');
        }
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return fail(res, 400, 'Email không hợp lệ.');
        }
        if (phone && !/^[0-9+\s().-]{8,20}$/.test(phone)) {
            return fail(res, 400, 'Số điện thoại không hợp lệ.');
        }

        try {
            db.prepare('UPDATE users SET full_name = ?, email = ?, phone = ? WHERE id = ?')
                .run(full_name, email || null, phone || null, req.session.user.id);
        } catch (e) {
            if (String(e.message).includes('UNIQUE')) return fail(res, 409, 'Email này đã được sử dụng.');
            throw e;
        }

        req.session.user.full_name = full_name; // để /api/auth/me trả tên mới
        res.status(200).json({ success: true, data: { full_name } });
    } catch (error) {
        fail(res, 500, 'Lỗi Server');
    }
});

// Đổi mật khẩu
router.put('/password', (req, res) => {
    try {
        const { current_password, new_password, confirm_password } = req.body;
        if ([current_password, new_password, confirm_password].some(v => typeof v !== 'string' || !v)) {
            return fail(res, 400, 'Vui lòng nhập đầy đủ thông tin.');
        }
        if (new_password.length < 8 || new_password.length > 72) {
            return fail(res, 400, 'Mật khẩu mới phải từ 8 đến 72 ký tự.');
        }
        if (Buffer.byteLength(new_password, 'utf8') > 72) {
            return fail(res, 400, 'Mật khẩu có ký tự Unicode quá dài. Vui lòng dùng mật khẩu ngắn hơn (tối đa 72 byte).');
        }
        if (new_password !== confirm_password) {
            return fail(res, 400, 'Mật khẩu nhập lại không khớp.');
        }

        const u = db.prepare('SELECT password FROM users WHERE id = ?').get(req.session.user.id);
        if (!u || !bcrypt.compareSync(current_password, u.password)) {
            return fail(res, 400, 'Mật khẩu hiện tại không đúng.');
        }
        if (bcrypt.compareSync(new_password, u.password)) {
            return fail(res, 400, 'Mật khẩu mới phải khác mật khẩu hiện tại.');
        }

        db.prepare('UPDATE users SET password = ?, must_change_password = 0 WHERE id = ?')
            .run(bcrypt.hashSync(new_password, 10), req.session.user.id);

        res.status(200).json({ success: true });
    } catch (error) {
        fail(res, 500, 'Lỗi Server');
    }
});

module.exports = router;
