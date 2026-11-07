const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated } = require('../middlewares/auth');

router.use(isAuthenticated);

// Danh sách thông báo của chính người đang đăng nhập
router.get('/', (req, res) => {
    try {
        const userId = req.session.user.id;

        const notifications = db.prepare(`
            SELECT id, title, content, category, link, is_read, created_at
            FROM notifications
            WHERE user_id = ?
            ORDER BY id DESC
            LIMIT 30
        `).all(userId);

        const unreadCount = db.prepare(`
            SELECT COUNT(*) AS count FROM notifications
            WHERE user_id = ? AND is_read = 0
        `).get(userId).count;

        res.status(200).json({ success: true, data: notifications, unreadCount });
    } catch (error) {
        res.status(500).json({ success: false });
    }
});

// Đánh dấu tất cả đã đọc
router.put('/mark-all-read', (req, res) => {
    try {
        db.prepare(`
            UPDATE notifications SET is_read = 1
            WHERE user_id = ? AND is_read = 0
        `).run(req.session.user.id);
        res.status(200).json({ success: true });
    } catch (error) {
        res.status(500).json({ success: false });
    }
});

// Đánh dấu 1 thông báo đã đọc (chỉ thông báo của chính mình)
router.put('/:id/read', (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id)) return res.status(400).json({ success: false });

        const r = db.prepare(`
            UPDATE notifications SET is_read = 1
            WHERE id = ? AND user_id = ?
        `).run(id, req.session.user.id);

        res.status(r.changes ? 200 : 404).json({ success: r.changes > 0 });
    } catch (error) {
        res.status(500).json({ success: false });
    }
});

module.exports = router;
