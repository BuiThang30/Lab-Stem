const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');
const { notifyUser, safe } = require('../db/notify');

// Chỉ Admin được kiểm duyệt diễn đàn
router.use(isAuthenticated, checkRole('admin'));

const PAGE_SIZE = 10;
const FILTERS = ['review', 'visible', 'hidden'];
const ROLE_TEXT = { student: 'Học sinh', teacher: 'Giáo viên', admin: 'Quản trị viên' };

const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const fail = (res, status, message) => res.status(status).json({ success: false, message });

const initials = (name) => {
    const p = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (!p.length) return '?';
    return (p.length === 1 ? p[0].slice(0, 2) : p[0][0] + p[p.length - 1][0]).toUpperCase();
};

/* Mỗi dòng = 1 bài viết kèm số liệu báo cáo ĐANG MỞ.
   "Cần xem xét" = bài đang hiển thị và còn ít nhất 1 báo cáo chưa xử lý. */
const BASE = `
    SELECT p.id, p.author_id, p.title, p.body, p.topic, p.status, p.mod_reason, p.moderated_by, p.moderated_at, p.created_at, p.link_url, p.pinned_at,
           u.full_name AS author_name, u.role AS author_role,
           (SELECT COUNT(*) FROM forum_likes    WHERE post_id = p.id) AS likes,
           (SELECT COUNT(*) FROM forum_comments WHERE post_id = p.id) AS comments,
           (SELECT COUNT(*) FROM forum_saves    WHERE post_id = p.id) AS saves,
           (SELECT COUNT(*) FROM forum_reports  WHERE post_id = p.id AND status = 'open') AS open_reports,
           (SELECT MAX(date(created_at, 'localtime')) FROM forum_reports WHERE post_id = p.id AND status = 'open') AS last_report_on,
           (SELECT reason FROM forum_reports WHERE post_id = p.id AND status = 'open'
             GROUP BY reason ORDER BY COUNT(*) DESC, MAX(created_at) DESC LIMIT 1) AS top_reason,
           (SELECT COUNT(*) FROM forum_reports  WHERE post_id = p.id) AS total_reports,
           date(p.created_at, 'localtime') AS posted_on,
           date(p.moderated_at, 'localtime') AS moderated_on
    FROM forum_posts p
    JOIN users u ON u.id = p.author_id
    WHERE p.status != 'deleted'
`;

const toItem = (r) => ({
    id: r.id,
    title: r.title,
    body: r.body.length > 600 ? r.body.slice(0, 600).trimEnd() + '…' : r.body,
    topic: r.topic || '',
    link_url: r.link_url || '',
    pinned: Boolean(r.pinned_at),
    status: r.status,
    author: r.author_name,
    initials: initials(r.author_name),
    role: ROLE_TEXT[r.author_role] || '',
    posted_on: r.posted_on,
    likes: r.likes, comments: r.comments, saves: r.saves,
    open_reports: r.open_reports,
    total_reports: r.total_reports,
    last_report_on: r.last_report_on || '',
    reason: r.top_reason || '',
    mod_reason: r.mod_reason || '',
    moderated_on: r.moderated_on || ''
});

/* ---------- GET /api/moderation?filter=review|visible|hidden&q=&page= ---------- */
router.get('/', (req, res) => {
    try {
        const filter = FILTERS.includes(req.query.filter) ? req.query.filter : 'review';
        const q = clean(req.query.q, 80).toLowerCase();
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);

        const all = db.prepare(BASE).all();
        const counts = {
            review: all.filter((r) => r.status === 'visible' && r.open_reports > 0).length,
            visible: all.filter((r) => r.status === 'visible').length,
            hidden: all.filter((r) => r.status === 'hidden').length
        };

        // Từ khóa cũng tìm trong lý do / nội dung các báo cáo của bài
        const reportText = new Map();
        db.prepare(`SELECT post_id, group_concat(reason || ' ' || COALESCE(detail, ''), ' ') AS t FROM forum_reports GROUP BY post_id`)
            .all().forEach((r) => reportText.set(r.post_id, r.t || ''));

        let rows = all.filter((r) => {
            if (filter === 'review' ? !(r.status === 'visible' && r.open_reports > 0) : r.status !== filter) return false;
            return !q || `${r.title} ${r.author_name} ${r.topic || ''} ${reportText.get(r.id) || ''}`.toLowerCase().includes(q);
        });

        rows.sort(filter === 'review'
            ? (a, b) => b.open_reports - a.open_reports || (a.last_report_on < b.last_report_on ? 1 : -1) || b.id - a.id
            : (a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : b.id - a.id));

        const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
        const cur = Math.min(page, pages);
        const data = rows.slice((cur - 1) * PAGE_SIZE, cur * PAGE_SIZE).map(toItem);
        res.status(200).json({ success: true, counts, data, total: rows.length, page: cur, pages });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- GET /api/moderation/:id/comments — xem ngữ cảnh (bình luận) của bài ---------- */
router.get('/:id/comments', (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const post = db.prepare("SELECT id FROM forum_posts WHERE id = ? AND status != 'deleted'").get(id);
        if (!post) return fail(res, 404, 'Không tìm thấy bài viết (có thể đã bị xóa).');
        const data = db.prepare(`
            SELECT c.id, c.body, u.full_name AS author, u.role, date(c.created_at, 'localtime') AS created_on
            FROM forum_comments c JOIN users u ON u.id = c.author_id
            WHERE c.post_id = ? ORDER BY c.created_at ASC, c.id ASC LIMIT 100
        `).all(id).map((c) => ({ ...c, role: ROLE_TEXT[c.role] || '' }));
        res.status(200).json({ success: true, data });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- POST /api/moderation/:id/:action  { reason }
   keep    : giữ bài, bỏ qua các báo cáo đang mở      (bài đang hiển thị, còn báo cáo)
   hide    : ẩn bài, các báo cáo đang mở chuyển "đã xử lý"   (bài đang hiển thị)
   delete  : xóa bài, các báo cáo đang mở chuyển "đã xử lý"  (bài đang hiển thị hoặc đang ẩn)
   restore : hiện lại bài đã ẩn                            (bài đang ẩn)
   Mọi thao tác đều bắt buộc có lý do. ---------- */
const ACTIONS = {
    keep:    { from: ['visible'], reports: 'dismissed', to: null },
    hide:    { from: ['visible'], reports: 'actioned',  to: 'hidden' },
    delete:  { from: ['visible', 'hidden'], reports: 'actioned', to: 'deleted' },
    restore: { from: ['hidden'], reports: null, to: 'visible' }
};

router.post('/:id/:action', (req, res) => {
    try {
        const id = Number(req.params.id);
        const act = ACTIONS[req.params.action];
        if (!act || !Number.isInteger(id) || id <= 0) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const reason = clean((req.body || {}).reason, 500);
        if (!reason) return fail(res, 400, 'Nhập lý do xử lý.');

        const adminId = req.session.user.id;
        const name = req.params.action;
        const out = db.transaction(() => {
            const post = db.prepare("SELECT * FROM forum_posts WHERE id = ? AND status != 'deleted'").get(id);
            if (!post) return { code: 404, message: 'Không tìm thấy bài viết (có thể đã bị xóa).' };
            if (!act.from.includes(post.status)) {
                return { code: 409, message: post.status === 'hidden' ? 'Bài viết đã bị ẩn trước đó.' : 'Bài viết đang hiển thị.' };
            }
            const reporters = db.prepare("SELECT DISTINCT reporter_id FROM forum_reports WHERE post_id = ? AND status = 'open'").all(id).map((r) => r.reporter_id);
            if (name === 'keep' && !reporters.length) return { code: 409, message: 'Bài viết không còn báo cáo nào cần xem xét.' };

            if (act.to) {
                db.prepare('UPDATE forum_posts SET status = ?, mod_reason = ?, moderated_by = ?, moderated_at = CURRENT_TIMESTAMP WHERE id = ?')
                    .run(act.to, name === 'restore' ? null : reason, adminId, id);
            }
            if (act.reports) {
                db.prepare("UPDATE forum_reports SET status = ?, handled_by = ?, handled_at = CURRENT_TIMESTAMP WHERE post_id = ? AND status = 'open'")
                    .run(act.reports, adminId, id);
            }
            return { ok: true, post, reporters };
        })();

        if (!out.ok) return fail(res, out.code, out.message);

        const link = '/student/forum';
        const t = out.post.title;
        safe(() => {
            if (name === 'keep') {
                out.reporters.forEach((uid) => notifyUser(uid, {
                    title: 'Báo cáo đã được xem xét',
                    content: `Quản trị viên đã xem xét báo cáo về bài "${t}" và quyết định giữ bài. Lý do: ${reason}`,
                    category: 'Diễn đàn', link
                }));
            } else {
                const text = {
                    hide: ['Bài viết đã bị ẩn', `Bài "${t}" đã bị ẩn khỏi diễn đàn. Lý do: ${reason}`],
                    delete: ['Bài viết đã bị xóa', `Bài "${t}" đã bị xóa khỏi diễn đàn. Lý do: ${reason}`],
                    restore: ['Bài viết đã hiển thị lại', `Bài "${t}" đã được hiển thị lại trên diễn đàn. Ghi chú: ${reason}`]
                }[name];
                notifyUser(out.post.author_id, { title: text[0], content: text[1], category: 'Diễn đàn', link });
            }
        });

        res.status(200).json({ success: true, action: name });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;
