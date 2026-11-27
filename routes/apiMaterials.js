const express = require('express');
const path = require('path');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');

router.use(isAuthenticated);
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const FORMATS = { '.pdf': 'PDF', '.docx': 'Word', '.pptx': 'PowerPoint', '.xlsx': 'Excel' };

/* Học sinh chỉ thấy tài liệu công khai (không gắn buổi học) hoặc gắn với buổi học của LỚP MÌNH.
 * Giáo viên/quản trị xem được tất cả. Trả về mệnh đề SQL (dùng alias m, rb) + tham số. */
function scopeFor(user) {
    if (user.role !== 'student') return { sql: '1=1', args: [] };
    const me = db.prepare('SELECT class_name FROM users WHERE id = ?').get(user.id);
    return { sql: "(m.booking_id IS NULL OR UPPER(TRIM(rb.class_name)) = UPPER(TRIM(?)))", args: [(me && me.class_name) || ''] };
}
const CARD_COLS = `m.id, m.author_id, m.booking_id, m.title, m.description, m.filename, m.format, m.url, m.created_at,
    length(m.content) AS size, u.full_name AS author_name, rb.lesson_name, rb.class_name, rb.usage_date`;
const FROM_SQL = `FROM materials m JOIN users u ON u.id = m.author_id LEFT JOIN room_bookings rb ON rb.id = m.booking_id`;

router.get('/', (req, res) => {
    const userId = req.session.user.id;
    const q = String(req.query.q || '').trim().toLowerCase();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const scope = scopeFor(req.session.user);
    const rows = db.prepare(`SELECT ${CARD_COLS},
        EXISTS(SELECT 1 FROM material_saves s WHERE s.material_id = m.id AND s.user_id = ?) AS saved
        ${FROM_SQL} WHERE ${scope.sql} ORDER BY m.id DESC`).all(userId, ...scope.args).filter(m =>
        (req.query.filter !== 'mine' || m.author_id === userId) && (req.query.filter !== 'saved' || m.saved)
        && (!req.query.format || m.format === req.query.format)
        && `${m.title} ${m.description || ''} ${m.lesson_name || ''}`.toLowerCase().includes(q));
    const canDelete = m => req.session.user.role === 'admin' || m.author_id === userId; // tác giả hoặc quản trị viên
    res.json({ success: true, data: rows.slice((page - 1) * 6, page * 6).map(m => ({ ...m, mine: canDelete(m) })), total: rows.length, page });
});

/* Liên kết hợp lệ: chỉ http/https (chặn javascript:, data:...), tối đa 2000 ký tự. Trả về URL chuẩn hoá hoặc null. */
function parseLink(value) {
    if (typeof value !== 'string' || !value.trim() || value.length > 2000) return null;
    try {
        const u = new URL(value.trim());
        return ['http:', 'https:'].includes(u.protocol) && u.hostname.includes('.') ? u.href : null;
    } catch (e) { return null; }
}

/* POST /api/materials — { title, description, booking_id, ...}
 *   Tệp:      { filename, content(base64) }  → PDF/DOCX/PPTX/XLSX ≤ 5 MB
 *   Liên kết: { url }                        → http(s), không cần tệp */
router.post('/', checkRole('teacher'), (req, res) => {
    const { title, description = '', filename, content, booking_id, url } = req.body;
    if (typeof title !== 'string' || !title.trim() || title.length > 200
        || typeof description !== 'string' || description.length > 2000) return fail(res, 400, 'Tên tài liệu hoặc mô tả không hợp lệ.');
    const bookingId = booking_id ? Number(booking_id) : null;
    if (bookingId !== null && (!Number.isSafeInteger(bookingId) || bookingId < 1)) return fail(res, 400, 'Buổi học không hợp lệ.');
    if (bookingId && !db.prepare('SELECT id FROM room_bookings WHERE id = ? AND teacher_id = ?').get(bookingId, req.session.user.id)) {
        return fail(res, 400, 'Chỉ được gắn tài liệu vào buổi học của bạn.');
    }

    if (url !== undefined && url !== null && url !== '') {
        const href = parseLink(url);
        if (!href) return fail(res, 400, 'Liên kết không hợp lệ. Nhập địa chỉ bắt đầu bằng http:// hoặc https://.');
        const result = db.prepare(`INSERT INTO materials (author_id, booking_id, title, description, filename, format, content, url)
            VALUES (?, ?, ?, ?, ?, 'Liên kết', ?, ?)`).run(req.session.user.id, bookingId, title.trim(), description.trim(),
            new URL(href).hostname, Buffer.alloc(0), href);
        return res.status(201).json({ success: true, id: result.lastInsertRowid });
    }

    if (typeof filename !== 'string' || filename.length > 200 || /[\\/\x00-\x1f]/.test(filename)) return fail(res, 400, 'Tên tệp không hợp lệ.');
    const ext = path.extname(filename).toLowerCase();
    if (!FORMATS[ext] || typeof content !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) {
        return fail(res, 400, 'Chọn tệp PDF, DOCX, PPTX hoặc XLSX, hoặc nhập liên kết.');
    }
    const bytes = Buffer.from(content, 'base64');
    if (!bytes.length || bytes.length > 5 * 1024 * 1024) return fail(res, 400, 'Tệp phải nhỏ hơn hoặc bằng 5 MB.');
    if (ext === '.pdf' ? bytes.subarray(0, 5).toString() !== '%PDF-' : bytes.subarray(0, 4).toString('hex') !== '504b0304') {
        return fail(res, 400, 'Nội dung tệp không khớp định dạng.');
    }
    const result = db.prepare(`INSERT INTO materials (author_id, booking_id, title, description, filename, format, content)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(req.session.user.id, bookingId, title.trim(), description.trim(), filename, FORMATS[ext], bytes);
    res.status(201).json({ success: true, id: result.lastInsertRowid });
});

/* GET /api/materials/:id — chi tiết 1 tài liệu (trang "Chi tiết tài liệu"). Ngoài phạm vi → 404. */
router.get('/:id', (req, res) => {
    const scope = scopeFor(req.session.user);
    const doc = db.prepare(`SELECT ${CARD_COLS}, rb.purpose,
        EXISTS(SELECT 1 FROM material_saves s WHERE s.material_id = m.id AND s.user_id = ?) AS saved
        ${FROM_SQL} WHERE m.id = ? AND ${scope.sql}`).get(req.session.user.id, Number(req.params.id), ...scope.args);
    if (!doc) return fail(res, 404, 'Không tìm thấy tài liệu.');
    res.json({ success: true, data: { ...doc, mine: req.session.user.role === 'admin' || doc.author_id === req.session.user.id } });
});

function visibleDoc(req, cols) {
    const scope = scopeFor(req.session.user);
    return db.prepare(`SELECT ${cols} ${FROM_SQL} WHERE m.id = ? AND ${scope.sql}`).get(Number(req.params.id), ...scope.args);
}

router.get('/:id/download', (req, res) => {
    const doc = visibleDoc(req, 'm.filename, m.content, m.url');
    if (!doc) return fail(res, 404, 'Không tìm thấy tài liệu.');
    if (doc.url) return res.redirect(doc.url);   // tài liệu dạng liên kết: chuyển tới địa chỉ gốc
    res.set('X-Content-Type-Options', 'nosniff').attachment(doc.filename).send(doc.content);
});

/* Xem trước tại trang: chỉ PDF, hiển thị inline (định dạng Office không có bản xem trước). */
router.get('/:id/preview', (req, res) => {
    const doc = visibleDoc(req, 'm.filename, m.format, m.content');
    if (!doc || doc.format !== 'PDF') return fail(res, 404, 'Không có bản xem trước.');
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Content-Type': 'application/pdf', 'Content-Disposition': 'inline', 'X-Frame-Options': 'SAMEORIGIN' }).send(doc.content);
});

router.put('/:id/save', (req, res) => {
    const id = Number(req.params.id);
    if (typeof req.body.saved !== 'boolean') return fail(res, 400, 'Trạng thái lưu không hợp lệ.');
    if (!visibleDoc(req, 'm.id')) return fail(res, 404, 'Không tìm thấy tài liệu.');
    if (req.body.saved) db.prepare('INSERT OR IGNORE INTO material_saves VALUES (?, ?)').run(id, req.session.user.id);
    else db.prepare('DELETE FROM material_saves WHERE material_id = ? AND user_id = ?').run(id, req.session.user.id);
    res.json({ success: true });
});

/* DELETE /api/materials/:id — tác giả (giáo viên) hoặc quản trị viên xóa tài liệu.
 * Gỡ luôn lượt lưu của người dùng và bỏ liên kết khỏi buổi học/yêu cầu đang đính kèm tài liệu này. */
router.delete('/:id', checkRole('teacher'), (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Mã tài liệu không hợp lệ.');
    const doc = db.prepare('SELECT id, author_id FROM materials WHERE id = ?').get(id);
    if (!doc) return fail(res, 404, 'Không tìm thấy tài liệu (có thể đã bị xóa).');
    if (req.session.user.role !== 'admin' && doc.author_id !== req.session.user.id) return fail(res, 403, 'Bạn chỉ xóa được tài liệu do chính mình đăng.');
    db.transaction(() => {
        db.prepare('DELETE FROM material_saves WHERE material_id = ?').run(id);
        db.prepare('UPDATE room_bookings SET material_id = NULL WHERE material_id = ?').run(id);
        db.prepare('DELETE FROM materials WHERE id = ?').run(id);
    })();
    res.json({ success: true });
});

module.exports = router;
