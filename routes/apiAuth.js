const express = require('express');
const router = express.Router();
const db = require('../db/database');
const bcrypt = require('bcrypt');

const DEFAULT_PASSWORD = '123456';

router.post('/login', (req, res) => {
    try {
        const { username, password } = req.body || {};
        if (typeof username !== 'string' || !username.trim() || username.length > 100
            || typeof password !== 'string' || !password || password.length > 1000) {
            return res.status(400).json({ success: false, message: 'Vui lòng nhập tài khoản và mật khẩu hợp lệ.' });
        }
        const user = db.prepare("SELECT * FROM users WHERE username = ?").get(username);

        if (user && bcrypt.compareSync(password, user.password)) {
            if (user.status === 'locked' || user.status === 'inactive') {
                return res.status(403).json({ success: false, message: 'Tài khoản đã bị khóa. Vui lòng liên hệ quản trị viên.' });
            }
            // Học sinh/giáo viên còn dùng mật khẩu mặc định 123456 -> bắt buộc đổi (popup đổi mật khẩu ở mọi trang)
            if (user.role !== 'admin' && password === DEFAULT_PASSWORD && !user.must_change_password) {
                db.prepare('UPDATE users SET must_change_password = 1 WHERE id = ?').run(user.id);
            }
            return req.session.regenerate(error => {
                if (error) return res.status(500).json({ success: false, message: 'Không thể tạo phiên đăng nhập.' });
                req.session.user = { id: user.id, username: user.username, role: user.role, full_name: user.full_name };
                req.session.save(error => {
                    if (error) return res.status(500).json({ success: false, message: 'Không thể lưu phiên đăng nhập.' });
                    res.status(200).json({ success: true, role: user.role });
                });
            });
        }
        return res.status(401).json({ success: false, message: 'Sai tài khoản hoặc mật khẩu' });
    } catch (error) {
        return res.status(500).json({ success: false, message: 'Lỗi Server' });
    }
});

router.get('/me', (req, res) => {
    if (req.session.user) {
        // Cờ đổi mật khẩu luôn đọc mới từ DB để admin cấp lại mật khẩu là có hiệu lực ngay cả khi phiên cũ còn sống
        const row = db.prepare('SELECT must_change_password AS m FROM users WHERE id = ?').get(req.session.user.id);
        return res.status(200).json({ success: true, user: { ...req.session.user, must_change_password: row && row.m ? 1 : 0 } });
    }
    return res.status(401).json({ success: false, message: 'Chưa đăng nhập' });
});

router.post('/logout', (req, res) => {
    req.session.destroy(error => {
        if (error) return res.status(500).json({ success: false, message: 'Không thể đăng xuất.' });
        res.clearCookie('connect.sid');
        res.status(200).json({ success: true });
    });
});

module.exports = router;
