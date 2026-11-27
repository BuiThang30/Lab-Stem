const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');
const { notifyAdmins, safe } = require('../db/notify');
const { parseAttachment, sendAttachment } = require('../db/attachment');

router.use(isAuthenticated);
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const validText = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
// Chuẩn hóa liên kết đính kèm: rỗng -> null; chỉ nhận http/https, tối đa 2000 ký tự
const parseLink = (v) => {
    if (v == null || String(v).trim() === '') return null;
    let u;
    try { u = new URL(String(v).trim()); } catch (e) { throw new Error('Đường dẫn không hợp lệ. Hãy nhập địa chỉ bắt đầu bằng http:// hoặc https://.'); }
    if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Đường dẫn không hợp lệ. Hãy nhập địa chỉ bắt đầu bằng http:// hoặc https://.');
    if (u.toString().length > 2000) throw new Error('Đường dẫn quá dài (tối đa 2.000 ký tự).');
    return u.toString();
};
const visible = id => db.prepare("SELECT id FROM forum_posts WHERE id = ? AND status = 'visible'").get(id);

/* =================== TÀI LIỆU & LIÊN KẾT (admin đăng, mọi người dùng xem) ===================
   Đặt trước các route '/:id'. */
const RES_COLS = `r.id, r.kind, r.title, r.description, r.topic, r.url, r.filename, r.size_bytes, r.created_at, u.full_name AS author_name`;
const toResource = (r) => ({ ...r, size: r.size_bytes || 0, size_bytes: undefined });

router.get('/resources', (req, res) => {
    const q = String(req.query.q || '').toLowerCase().trim();
    const kind = ['file', 'link'].includes(req.query.kind) ? req.query.kind : '';
    const rows = db.prepare(`SELECT ${RES_COLS} FROM forum_resources r JOIN users u ON u.id = r.created_by
        WHERE r.status = 'visible' ORDER BY r.id DESC`).all()
        .filter(r => (!kind || r.kind === kind) && `${r.title} ${r.description || ''} ${r.topic || ''}`.toLowerCase().includes(q));
    res.json({ success: true, data: rows.map(toResource), total: rows.length });
});

router.get('/resources/:id/file', (req, res) => {
    const r = db.prepare("SELECT filename, file_data FROM forum_resources WHERE id = ? AND kind = 'file' AND status = 'visible'").get(Number(req.params.id));
    if (!r || !r.file_data) return fail(res, 404, 'Không tìm thấy tài liệu.');
    sendAttachment(res, r.filename, r.file_data);
});

router.post('/resources', checkRole('admin'), (req, res) => {
    const b = req.body || {};
    const kind = b.kind === 'link' ? 'link' : 'file';
    if (!validText(b.title, 200)) return fail(res, 400, 'Nhập tiêu đề (tối đa 200 ký tự).');
    const description = typeof b.description === 'string' ? b.description.trim() : '';
    const topic = typeof b.topic === 'string' ? b.topic.trim() : '';
    if (description.length > 2000) return fail(res, 400, 'Mô tả tối đa 2.000 ký tự.');
    if (topic.length > 80) return fail(res, 400, 'Chủ đề tối đa 80 ký tự.');

    let url = null, file = null;
    if (kind === 'link') {
        try {
            const u = new URL(String(b.url || '').trim());
            if (!['http:', 'https:'].includes(u.protocol)) throw new Error('protocol');
            url = u.toString();
        } catch (e) { return fail(res, 400, 'Nhập đường dẫn bắt đầu bằng http:// hoặc https://.'); }
        if (url.length > 2000) return fail(res, 400, 'Đường dẫn quá dài.');
    } else {
        try { file = parseAttachment(b.attachment); } catch (e) { return fail(res, 400, e.message); }
        if (!file) return fail(res, 400, 'Chọn tệp tài liệu (PDF, Word, Excel hoặc PowerPoint).');
    }
    const r = db.prepare(`INSERT INTO forum_resources (kind, title, description, topic, url, filename, file_data, size_bytes, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(kind, b.title.trim(), description || null, topic || null, url, file ? file.name : null, file ? file.bytes : null, file ? file.bytes.length : null, req.session.user.id);
    res.status(201).json({ success: true, id: r.lastInsertRowid });
});

router.put('/resources/:id', checkRole('admin'), (req, res) => {
    const id = Number(req.params.id), b = req.body || {};
    if (!db.prepare("SELECT 1 FROM forum_resources WHERE id = ? AND status = 'visible'").get(id)) return fail(res, 404, 'Không tìm thấy tài liệu.');
    if (!validText(b.title, 200)) return fail(res, 400, 'Nhập tiêu đề (tối đa 200 ký tự).');
    const description = typeof b.description === 'string' ? b.description.trim().slice(0, 2000) : '';
    const topic = typeof b.topic === 'string' ? b.topic.trim().slice(0, 80) : '';
    db.prepare('UPDATE forum_resources SET title = ?, description = ?, topic = ? WHERE id = ?').run(b.title.trim(), description || null, topic || null, id);
    res.json({ success: true });
});

router.delete('/resources/:id', checkRole('admin'), (req, res) => {
    const r = db.prepare("UPDATE forum_resources SET status = 'deleted', file_data = NULL WHERE id = ? AND status = 'visible'").run(Number(req.params.id));
    if (!r.changes) return fail(res, 404, 'Không tìm thấy tài liệu.');
    res.json({ success: true });
});

router.get('/', (req, res) => {
    const userId = req.session.user.id;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const q = String(req.query.q || '').toLowerCase().trim();
    const rows = db.prepare(`SELECT p.id, p.author_id, p.title, p.body, p.topic, p.status, p.mod_reason, p.created_at, p.attachment_name, p.link_url, p.pinned_at,
        u.full_name AS author_name, u.role AS author_role,
        (SELECT COUNT(*) FROM forum_likes WHERE post_id = p.id) AS likes,
        (SELECT COUNT(*) FROM forum_comments WHERE post_id = p.id) AS comments,
        EXISTS(SELECT 1 FROM forum_likes WHERE post_id = p.id AND user_id = ?) AS liked,
        EXISTS(SELECT 1 FROM forum_saves WHERE post_id = p.id AND user_id = ?) AS saved
        FROM forum_posts p JOIN users u ON u.id = p.author_id
        WHERE p.status = 'visible' OR (p.author_id = ? AND p.status = 'hidden') ORDER BY (p.pinned_at IS NOT NULL AND p.status = 'visible') DESC, p.pinned_at DESC, p.id DESC`).all(userId, userId, userId)
        .filter(p => (req.query.filter !== 'mine' || p.author_id === userId) && (req.query.filter !== 'saved' || p.saved)
            && (!req.query.topic || p.topic === req.query.topic) && `${p.title} ${p.body} ${p.topic || ''}`.toLowerCase().includes(q));
    const topics = db.prepare("SELECT topic, COUNT(*) AS count FROM forum_posts WHERE status = 'visible' AND topic != '' GROUP BY topic ORDER BY count DESC").all();
    res.json({ success: true, data: rows.slice((page - 1) * 4, page * 4).map(p => ({ ...p, mine: p.author_id === userId, pinned: Boolean(p.pinned_at) && p.status === 'visible' })), total: rows.length, page, topics, is_admin: req.session.user.role === 'admin' });
});

router.post('/', (req, res) => {
    const { title, body, topic = '' } = req.body;
    if (!validText(title, 200) || !validText(body, 10000) || typeof topic !== 'string' || topic.length > 80) return fail(res, 400, 'Nhập tiêu đề và nội dung hợp lệ.');
    let attachment;
    try { attachment = parseAttachment(req.body.attachment); } catch (e) { return fail(res, 400, e.message); }
    let link;
    try { link = parseLink(req.body.link_url); } catch (e) { return fail(res, 400, e.message); }
    const result = db.prepare('INSERT INTO forum_posts (author_id, title, body, topic, attachment_name, attachment_data, link_url) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(req.session.user.id, title.trim(), body.trim(), topic.trim(), attachment ? attachment.name : null, attachment ? attachment.bytes : null, link);
    res.status(201).json({ success: true, id: result.lastInsertRowid });
});

router.get('/:id/attachment', (req, res) => {
    const p = db.prepare('SELECT author_id, status, attachment_name, attachment_data FROM forum_posts WHERE id = ?').get(Number(req.params.id));
    const me = req.session.user;
    if (p && p.status === 'deleted' && me.role !== 'admin') return fail(res, 404, 'Bài viết không còn tồn tại.');
    if (!p || !p.attachment_data || (p.status !== 'visible' && p.author_id !== me.id && me.role !== 'admin')) return fail(res, 404, 'Bài viết không có tệp đính kèm.');
    sendAttachment(res, p.attachment_name, p.attachment_data);
});

/* PUT /api/forum/:id/pin  { pinned: true|false } — chỉ quản trị viên. Bài ghim luôn nằm đầu danh sách. */
router.put('/:id/pin', checkRole('admin'), (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Mã bài viết không hợp lệ.');
    if (typeof req.body.pinned !== 'boolean') return fail(res, 400, 'Trạng thái không hợp lệ.');
    if (!visible(id)) return fail(res, 404, 'Chỉ ghim được bài viết đang hiển thị.');
    db.prepare(`UPDATE forum_posts SET pinned_at = ${req.body.pinned ? 'CURRENT_TIMESTAMP' : 'NULL'} WHERE id = ?`).run(id);
    res.json({ success: true });
});

for (const action of ['like', 'save']) {
    router.put(`/:id/${action}`, (req, res) => {
        const id = Number(req.params.id);
        if (!visible(id)) return fail(res, 404, 'Bài viết không còn hiển thị.');
        if (typeof req.body.active !== 'boolean') return fail(res, 400, 'Trạng thái không hợp lệ.');
        const table = action === 'like' ? 'forum_likes' : 'forum_saves';
        if (req.body.active) db.prepare(`INSERT OR IGNORE INTO ${table} VALUES (?, ?)`).run(id, req.session.user.id);
        else db.prepare(`DELETE FROM ${table} WHERE post_id = ? AND user_id = ?`).run(id, req.session.user.id);
        res.json({ success: true });
    });
}

/* DELETE /api/forum/:id — người đăng tự xóa bài của mình.
 * Xóa mềm giống thao tác xóa của quản lý (status = 'deleted'): bài biến mất khỏi diễn đàn nhưng nội dung vẫn còn trong DB
 * để quản lý đối chiếu khi cần. Báo cáo đang mở của bài được đóng lại vì nội dung đã được gỡ. */
router.delete('/:id', (req, res) => {
    const id = Number(req.params.id), me = req.session.user.id;
    if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Mã bài viết không hợp lệ.');
    const out = db.transaction(() => {
        const post = db.prepare('SELECT id, author_id, status FROM forum_posts WHERE id = ?').get(id);
        if (!post || post.status === 'deleted') return { code: 404, message: 'Không tìm thấy bài viết (có thể đã bị xóa).' };
        // 404 thay vì 403 cho bài của người khác: client coi 403 là hết phiên đăng nhập và chuyển về /login
        if (post.author_id !== me) return { code: 404, message: 'Không tìm thấy bài viết của bạn (có thể đã bị xóa).' };
        if (post.status !== 'visible') return { code: 409, message: 'Bài viết đang bị quản lý ẩn nên bạn chưa thể tự xóa. Hãy liên hệ giáo viên quản lý.' };
        db.prepare("UPDATE forum_posts SET status = 'deleted', mod_reason = 'Tác giả tự xóa bài', moderated_at = CURRENT_TIMESTAMP WHERE id = ?").run(id);
        db.prepare("UPDATE forum_reports SET status = 'actioned', handled_at = CURRENT_TIMESTAMP WHERE post_id = ? AND status = 'open'").run(id);
        return { ok: true };
    })();
    if (!out.ok) return fail(res, out.code, out.message);
    res.json({ success: true });
});

router.get('/:id/comments', (req, res) => {
    const id = Number(req.params.id);
    if (!visible(id)) return fail(res, 404, 'Bài viết không còn hiển thị.');
    const rows = db.prepare(`SELECT c.id, c.body, c.created_at, u.full_name AS author_name FROM forum_comments c
        JOIN users u ON u.id = c.author_id WHERE post_id = ? ORDER BY c.id`).all(id);
    res.json({ success: true, data: rows });
});

router.post('/:id/comments', (req, res) => {
    const id = Number(req.params.id);
    if (!visible(id)) return fail(res, 404, 'Bài viết không còn hiển thị.');
    if (!validText(req.body.body, 2000)) return fail(res, 400, 'Nhập bình luận (tối đa 2.000 ký tự).');
    db.prepare('INSERT INTO forum_comments (post_id, author_id, body) VALUES (?, ?, ?)').run(id, req.session.user.id, req.body.body.trim());
    res.status(201).json({ success: true });
});

router.post('/:id/report', (req, res) => {
    const id = Number(req.params.id);
    if (!visible(id)) return fail(res, 404, 'Bài viết không còn hiển thị.');
    if (!validText(req.body.reason, 200)) return fail(res, 400, 'Nhập lý do báo cáo (tối đa 200 ký tự).');
    if (db.prepare("SELECT id FROM forum_reports WHERE post_id = ? AND reporter_id = ? AND status = 'open'").get(id, req.session.user.id)) {
        return fail(res, 409, 'Bạn đã báo cáo bài viết này. Quản lý đang xem xét.');
    }
    db.prepare('INSERT INTO forum_reports (post_id, reporter_id, reason) VALUES (?, ?, ?)').run(id, req.session.user.id, req.body.reason.trim());
    safe(() => notifyAdmins({ title: 'Có báo cáo bài viết mới', content: 'Vui lòng kiểm tra nội dung được báo cáo.', category: 'Diễn đàn', link: '/admin/moderation' }));
    res.status(201).json({ success: true });
});

module.exports = router;
