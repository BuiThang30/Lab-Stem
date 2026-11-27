const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');
const { notifyUser, safe } = require('../db/notify');

/* Tin tức truyền thông: mọi tài khoản đăng nhập đều đọc được; chỉ admin đăng / sửa / ghim / xóa. */
router.use(isAuthenticated);

const PAGE_SIZE = 6;
const CATEGORIES = ['Thông báo', 'Sự kiện', 'Hoạt động STEM', 'Hướng dẫn', 'Khác'];
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const clean = (v, max) => String(v ?? '').trim().slice(0, max);

const COLS = `n.id, n.title, n.category, n.summary, n.body, n.link_url, n.pinned_at, n.created_at, n.updated_at, u.full_name AS author_name`;
const toItem = (r) => ({ ...r, pinned: Boolean(r.pinned_at), pinned_at: undefined });

function parseLink(v) {
    if (v == null || String(v).trim() === '') return null;
    let u;
    try { u = new URL(String(v).trim()); } catch (e) { throw new Error('Đường dẫn không hợp lệ. Hãy nhập địa chỉ bắt đầu bằng http:// hoặc https://.'); }
    if (!['http:', 'https:'].includes(u.protocol)) throw new Error('Đường dẫn không hợp lệ. Hãy nhập địa chỉ bắt đầu bằng http:// hoặc https://.');
    if (u.toString().length > 2000) throw new Error('Đường dẫn quá dài (tối đa 2.000 ký tự).');
    return u.toString();
}

/* Kiểm tra và chuẩn hóa nội dung tin; ném lỗi có message tiếng Việt */
function parseNews(b = {}) {
    const title = clean(b.title, 200), body = clean(b.body, 10000), summary = clean(b.summary, 300);
    const category = CATEGORIES.includes(b.category) ? b.category : null;
    if (!title) throw new Error('Nhập tiêu đề (tối đa 200 ký tự).');
    if (!category) throw new Error('Chọn chuyên mục hợp lệ.');
    if (!body) throw new Error('Nhập nội dung tin (tối đa 10.000 ký tự).');
    return { title, category, summary: summary || null, body, link: parseLink(b.link_url) };
}

/* GET /api/news?q=&category=&page= */
router.get('/', (req, res) => {
    const q = String(req.query.q || '').toLowerCase().trim();
    const category = CATEGORIES.includes(req.query.category) ? req.query.category : '';
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const rows = db.prepare(`SELECT ${COLS} FROM news n JOIN users u ON u.id = n.created_by
        WHERE n.status = 'published'
        ORDER BY (n.pinned_at IS NOT NULL) DESC, n.pinned_at DESC, n.id DESC`).all()
        .filter(n => (!category || n.category === category) && `${n.title} ${n.summary || ''} ${n.body}`.toLowerCase().includes(q));
    res.json({ success: true, data: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map(toItem), total: rows.length, page,
        page_size: PAGE_SIZE, categories: CATEGORIES, is_admin: req.session.user.role === 'admin' });
});

/* POST /api/news — admin đăng tin. notify=true: gửi thông báo tới mọi học sinh, giáo viên đang hoạt động. */
router.post('/', checkRole('admin'), (req, res) => {
    let n;
    try { n = parseNews(req.body); } catch (e) { return fail(res, 400, e.message); }
    const r = db.prepare(`INSERT INTO news (title, category, summary, body, link_url, pinned_at, created_by)
        VALUES (?, ?, ?, ?, ?, ${req.body.pinned === true ? 'CURRENT_TIMESTAMP' : 'NULL'}, ?)`)
        .run(n.title, n.category, n.summary, n.body, n.link, req.session.user.id);
    if (req.body.notify === true) {
        safe(() => db.transaction(() => {
            db.prepare("SELECT id, role FROM users WHERE role IN ('student', 'teacher') AND COALESCE(status, 'active') = 'active'").all().forEach(u =>
                notifyUser(u.id, { title: `Tin mới: ${n.title}`, content: n.summary || n.body.slice(0, 120), category: 'Tin tức', link: `/${u.role}/news`, email: req.body.email === true }));
        })());
    }
    res.status(201).json({ success: true, id: r.lastInsertRowid });
});

router.put('/:id', checkRole('admin'), (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Mã tin không hợp lệ.');
    let n;
    try { n = parseNews(req.body); } catch (e) { return fail(res, 400, e.message); }
    const r = db.prepare("UPDATE news SET title = ?, category = ?, summary = ?, body = ?, link_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'published'")
        .run(n.title, n.category, n.summary, n.body, n.link, id);
    if (!r.changes) return fail(res, 404, 'Không tìm thấy tin (có thể đã bị xóa).');
    res.json({ success: true });
});

router.put('/:id/pin', checkRole('admin'), (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Mã tin không hợp lệ.');
    if (typeof req.body.pinned !== 'boolean') return fail(res, 400, 'Trạng thái không hợp lệ.');
    const r = db.prepare(`UPDATE news SET pinned_at = ${req.body.pinned ? 'CURRENT_TIMESTAMP' : 'NULL'} WHERE id = ? AND status = 'published'`).run(id);
    if (!r.changes) return fail(res, 404, 'Không tìm thấy tin (có thể đã bị xóa).');
    res.json({ success: true });
});

router.delete('/:id', checkRole('admin'), (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Mã tin không hợp lệ.');
    const r = db.prepare("UPDATE news SET status = 'deleted', pinned_at = NULL WHERE id = ? AND status = 'published'").run(id);
    if (!r.changes) return fail(res, 404, 'Không tìm thấy tin (có thể đã bị xóa).');
    res.json({ success: true });
});

module.exports = router;
