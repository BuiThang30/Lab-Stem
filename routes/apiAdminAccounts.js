const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');
const { formatCode } = require('../db/notify');

// Chỉ Admin quản lý tài khoản
router.use(isAuthenticated, checkRole('admin'));

/* ---------- Migration (chạy an toàn nhiều lần): cột mới cho bảng users + bảng đợt nhập ---------- */
const addCol = (table, col, type) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
    if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
};
addCol('users', 'status', "TEXT DEFAULT 'active'");     // active | inactive
addCol('users', 'code', 'TEXT');                         // mã HS/GV (nhập từ bảng tính)
addCol('users', 'must_change_password', 'INTEGER DEFAULT 0');
addCol('users', 'id_photo', 'TEXT');                     // đường dẫn ảnh thẻ
db.exec(`
  CREATE TABLE IF NOT EXISTS account_import_batches (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    file_name TEXT,
    sheet TEXT,
    total INTEGER,
    must_change_password INTEGER DEFAULT 1,
    created_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);

/* ---------- Tiện ích ---------- */
const PAGE_SIZE = 10;
const MAX_IMPORT_CHUNK = 100;
const MAX_PHOTO = 5 * 1024 * 1024;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USER_RE = /^[a-z0-9._-]{3,50}$/;
const PHONE_RE = /^[0-9+\s().-]{8,20}$/;
const ROLES = ['student', 'teacher'];

const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const fail = (res, status, message, code) => res.status(status).json({ success: false, message, ...(code ? { code } : {}) });

const PW_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const genPassword = (len = 10) => Array.from({ length: len }, () => PW_CHARS[crypto.randomInt(PW_CHARS.length)]).join('');

// Số phiếu còn mở: phiếu mượn đã duyệt / đang mượn / quá hạn + phòng đang sử dụng
const OPEN_LOANS = `(
    (SELECT COUNT(*) FROM borrow_requests br WHERE br.user_id = u.id AND br.status IN ('approved', 'borrowing', 'overdue'))
  + (SELECT COUNT(*) FROM room_bookings rb WHERE rb.teacher_id = u.id AND rb.status = 'approved' AND rb.handed_at IS NOT NULL)
)`;

const USER_SELECT = `
    SELECT u.id, u.username, u.role, u.full_name, u.class_name, u.email, u.phone, u.code,
           COALESCE(u.status, 'active') AS status, ${OPEN_LOANS} AS open_loans
    FROM users u
`;

const getManaged = (id) => db.prepare(`${USER_SELECT} WHERE u.id = ? AND u.role IN ('student', 'teacher')`).get(id);
const idOf = (req) => { const n = Number(req.params.id); return Number.isInteger(n) && n > 0 ? n : null; };

function uniqueMessage(e) {
    const m = String(e.message);
    if (!m.includes('UNIQUE')) return null;
    if (m.includes('users.email')) return 'Email này đã được sử dụng.';
    if (m.includes('users.username')) return 'Tên đăng nhập đã được sử dụng.';
    return 'Thông tin bị trùng với tài khoản khác.';
}

// Lưu ảnh thẻ từ data URL (JPG/PNG ≤ 5 MB) → '/uploads/id-photos/xxxx.jpg'
function saveIdPhoto(dataUrl) {
    const s = String(dataUrl || '');
    const m = /^data:image\/(png|jpeg);base64,/.exec(s.slice(0, 40));
    if (!m) throw Object.assign(new Error('Ảnh thẻ phải là tệp JPG hoặc PNG.'), { status: 400 });
    const buf = Buffer.from(s.slice(m[0].length), 'base64');
    if (!buf.length || buf.length > MAX_PHOTO) throw Object.assign(new Error('Ảnh thẻ tối đa 5 MB.'), { status: 400 });
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    if ((m[1] === 'png' && !isPng) || (m[1] === 'jpeg' && !isJpg)) throw Object.assign(new Error('Tệp ảnh không hợp lệ.'), { status: 400 });
    const dir = path.join(__dirname, '..', 'uploads', 'id-photos');
    fs.mkdirSync(dir, { recursive: true });
    const name = crypto.randomBytes(12).toString('hex') + (isPng ? '.png' : '.jpg');
    fs.writeFileSync(path.join(dir, name), buf);
    return `/uploads/id-photos/${name}`;
}

/* ---------- GET /api/admin/accounts?filter=all|student|teacher|inactive&q=&page= ---------- */
router.get('/', (req, res) => {
    try {
        const filter = ['student', 'teacher', 'inactive'].includes(req.query.filter) ? req.query.filter : 'all';
        const q = clean(req.query.q, 80);
        const where = ["u.role IN ('student', 'teacher')"];
        const args = [];
        if (filter === 'student' || filter === 'teacher') { where.push('u.role = ?'); args.push(filter); }
        if (filter === 'inactive') where.push("COALESCE(u.status, 'active') = 'inactive'");
        if (q) {
            const like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
            where.push("(u.full_name LIKE ? ESCAPE '\\' OR COALESCE(u.class_name, '') LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\' OR COALESCE(u.code, '') LIKE ? ESCAPE '\\')");
            args.push(like, like, like, like);
        }
        const cond = where.join(' AND ');

        const total = db.prepare(`SELECT COUNT(*) AS c FROM users u WHERE ${cond}`).get(...args).c;
        const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
        const page = Math.min(Math.max(1, parseInt(req.query.page, 10) || 1), pages);

        const data = db.prepare(`${USER_SELECT} WHERE ${cond} ORDER BY u.id DESC LIMIT ? OFFSET ?`)
            .all(...args, PAGE_SIZE, (page - 1) * PAGE_SIZE);

        const st = db.prepare(`
            SELECT COUNT(*) AS total,
                   COALESCE(SUM(role = 'student'), 0) AS students,
                   COALESCE(SUM(role = 'teacher'), 0) AS teachers
            FROM users WHERE role IN ('student', 'teacher')
        `).get();

        res.status(200).json({ success: true, data, total, page, pages, pageSize: PAGE_SIZE, stats: st });
    } catch (error) {
        fail(res, 500, error.message);
    }
});

/* ---------- GET /api/admin/accounts/meta — danh sách lớp cho ô chọn lớp ---------- */
router.get('/meta', (req, res) => {
    try {
        const used = db.prepare("SELECT DISTINCT class_name FROM users WHERE role = 'student' AND class_name IS NOT NULL AND TRIM(class_name) <> ''").all().map(r => r.class_name);
        const defaults = [];
        [10, 11, 12].forEach(g => ['A1', 'A2', 'A3', 'A4'].forEach(c => defaults.push(g + c)));
        const classes = [...new Set([...defaults, ...used])].sort((a, b) => a.localeCompare(b, 'vi', { numeric: true }));
        res.status(200).json({ success: true, classes });
    } catch (error) {
        fail(res, 500, error.message);
    }
});

/* ---------- GET /api/admin/accounts/template — tệp CSV mẫu ---------- */
router.get('/template', (req, res) => {
    const rows = [
        ['Mã HS/GV', 'Họ và tên', 'Vai trò', 'Lớp', 'Email', 'Tên đăng nhập'],
        ['HS10244', 'Nguyễn An', 'Học sinh', '11A1', 'an.nguyen@example.edu.vn', ''],
        ['GV0021', 'Trần Huy', 'Giáo viên', '', 'huy.gv@example.edu.vn', 'gv.huy']
    ];
    const csv = '﻿' + rows.map(r => r.join(',')).join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="mau-nhap-tai-khoan.csv"');
    res.send(csv);
});

/* ---------- POST /api/admin/accounts — tạo từng tài khoản ---------- */
router.post('/', (req, res) => {
    try {
        const b = req.body || {};
        const role = String(b.role || '');
        const full_name = clean(b.full_name, 100);
        const class_name = clean(b.class_name, 20).toUpperCase();
        const username = clean(b.username, 50).toLowerCase();
        const email = clean(b.email, 120);
        const phone = clean(b.phone, 20);
        const mode = ['generate', 'manual', 'email'].includes(b.password_mode) ? b.password_mode : 'generate';
        const mustChange = b.must_change_password === false ? 0 : 1;

        if (!ROLES.includes(role)) return fail(res, 400, 'Chọn vai trò.');
        if (!full_name) return fail(res, 400, 'Nhập họ và tên.');
        if (role === 'student' && !class_name) return fail(res, 400, 'Chọn lớp của học sinh.');
        if (!USER_RE.test(username)) return fail(res, 400, 'Tên đăng nhập dùng 3–50 ký tự a–z, 0–9, dấu chấm, gạch ngang hoặc gạch dưới.');
        if (email && !EMAIL_RE.test(email)) return fail(res, 400, 'Email không hợp lệ.');
        if (phone && !PHONE_RE.test(phone)) return fail(res, 400, 'Số điện thoại không hợp lệ.');
        if (mode === 'email') return fail(res, 400, 'Hệ thống chưa cấu hình gửi email. Chọn "Tự tạo" hoặc "Quản trị viên tự đặt".', 'EMAIL_UNAVAILABLE');

        let password;
        if (mode === 'manual') {
            password = String(b.password ?? '');
            if (password.length < 8 || password.length > 72) return fail(res, 400, 'Mật khẩu tạm thời phải từ 8 đến 72 ký tự.');
        } else {
            password = genPassword();
        }

        const photo = b.id_photo ? saveIdPhoto(b.id_photo) : null;
        const r = db.prepare(`
            INSERT INTO users (username, password, role, full_name, class_name, email, phone, status, must_change_password, id_photo)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
        `).run(username, bcrypt.hashSync(password, 10), role, full_name, role === 'student' ? class_name : null, email || null, phone || null, mustChange, photo);

        res.status(201).json({ success: true, data: { id: r.lastInsertRowid, username, ...(mode === 'generate' ? { password } : {}) } });
    } catch (error) {
        const dup = uniqueMessage(error);
        if (dup) return fail(res, 409, dup);
        fail(res, error.status || 500, error.message);
    }
});

/* ---------- PUT /api/admin/accounts/:id — cập nhật họ tên / lớp / email / trạng thái / ảnh thẻ ---------- */
router.put('/:id', (req, res) => {
    try {
        const id = idOf(req);
        if (!id) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const u = getManaged(id);
        if (!u) return fail(res, 404, 'Không tìm thấy tài khoản.');

        const b = req.body || {};
        const full_name = clean(b.full_name, 100);
        const email = clean(b.email, 120);
        const status = b.status === undefined ? u.status : String(b.status);
        if (!full_name) return fail(res, 400, 'Họ và tên không được để trống.');
        if (email && !EMAIL_RE.test(email)) return fail(res, 400, 'Email không hợp lệ.');
        if (!['active', 'inactive'].includes(status)) return fail(res, 400, 'Trạng thái không hợp lệ.');

        let class_name = u.class_name;
        if (u.role === 'student' && b.class_name) class_name = clean(b.class_name, 20).toUpperCase();

        const photo = b.id_photo ? saveIdPhoto(b.id_photo) : null;
        db.prepare(`
            UPDATE users SET full_name = ?, email = ?, status = ?, class_name = ?, id_photo = COALESCE(?, id_photo)
            WHERE id = ?
        `).run(full_name, email || null, status, u.role === 'student' ? class_name : null, photo, id);

        res.status(200).json({ success: true });
    } catch (error) {
        const dup = uniqueMessage(error);
        if (dup) return fail(res, 409, dup);
        fail(res, error.status || 500, error.message);
    }
});

/* ---------- POST /api/admin/accounts/:id/reset-password  { method: generate|manual|email, password } ---------- */
router.post('/:id/reset-password', (req, res) => {
    try {
        const id = idOf(req);
        if (!id) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const u = getManaged(id);
        if (!u) return fail(res, 404, 'Không tìm thấy tài khoản.');

        const method = String((req.body || {}).method || 'generate');
        if (method === 'email') return fail(res, 400, 'Hệ thống chưa cấu hình gửi email. Chọn cách khác để cấp lại mật khẩu.', 'EMAIL_UNAVAILABLE');

        let password;
        if (method === 'manual') {
            password = String(req.body.password ?? '');
            if (password.length < 8 || password.length > 72) return fail(res, 400, 'Mật khẩu phải từ 8 đến 72 ký tự.');
        } else {
            password = genPassword();
        }
        db.prepare('UPDATE users SET password = ?, must_change_password = 1 WHERE id = ?').run(bcrypt.hashSync(password, 10), id);
        res.status(200).json({ success: true, data: method === 'manual' ? {} : { password } });
    } catch (error) {
        fail(res, 500, error.message);
    }
});

/* ---------- DELETE /api/admin/accounts/:id  { reason } — chỉ xóa tài khoản đã ngừng hoạt động, không còn phiếu mở ---------- */
router.delete('/:id', (req, res) => {
    try {
        const id = idOf(req);
        if (!id) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const u = getManaged(id);
        if (!u) return fail(res, 404, 'Không tìm thấy tài khoản.');
        if (u.open_loans > 0) return fail(res, 409, 'Tài khoản còn phiếu mượn hoặc phòng chưa trả.', 'OPEN_LOANS');
        if (u.status !== 'inactive') return fail(res, 409, 'Chỉ xóa được tài khoản đã ngừng hoạt động.');

        try {
            db.transaction(() => {
                db.prepare('DELETE FROM notifications WHERE user_id = ?').run(id);
                db.prepare('DELETE FROM forum_likes WHERE user_id = ?').run(id);
                db.prepare('DELETE FROM forum_saves WHERE user_id = ?').run(id);
                db.prepare('DELETE FROM users WHERE id = ?').run(id);
            })();
        } catch (e) {
            if (/FOREIGN KEY/i.test(e.message)) {
                return fail(res, 409, 'Tài khoản đã có lịch sử mượn, đặt phòng hoặc bài viết nên không thể xóa. Hãy để ở trạng thái ngừng hoạt động.');
            }
            throw e;
        }
        res.status(200).json({ success: true });
    } catch (error) {
        fail(res, 500, error.message);
    }
});

/* =================== NHẬP TỪ BẢNG TÍNH =================== */
const lowerList = (v) => (Array.isArray(v) ? v : []).map(x => String(x ?? '').trim().toLowerCase()).filter(Boolean).slice(0, 5000);

function findExisting(column, values) {
    if (!values.length) return [];
    const found = new Set();
    const stmtFor = (n) => db.prepare(`SELECT LOWER(${column}) AS v FROM users WHERE LOWER(${column}) IN (${new Array(n).fill('?').join(',')})`);
    for (let i = 0; i < values.length; i += 500) {
        const part = values.slice(i, i + 500);
        stmtFor(part.length).all(...part).forEach(r => found.add(r.v));
    }
    return [...found];
}

/* POST /import/check { codes, usernames, emails } → những giá trị đã có trong hệ thống */
router.post('/import/check', (req, res) => {
    try {
        const b = req.body || {};
        res.status(200).json({
            success: true,
            data: { existing: {
                codes: findExisting('code', lowerList(b.codes)),
                usernames: findExisting('username', lowerList(b.usernames)),
                emails: findExisting('email', lowerList(b.emails))
            } }
        });
    } catch (error) {
        fail(res, 500, error.message);
    }
});

/* POST /import/batches → mở đợt nhập, trả mã đợt NH-0014 */
router.post('/import/batches', (req, res) => {
    try {
        const b = req.body || {};
        const total = Number(b.total);
        const r = db.prepare('INSERT INTO account_import_batches (file_name, sheet, total, must_change_password, created_by) VALUES (?, ?, ?, ?, ?)')
            .run(clean(b.file_name, 200), clean(b.sheet, 100), Number.isInteger(total) ? total : null, b.must_change_password === false ? 0 : 1, req.session.user.id);
        res.status(201).json({ success: true, data: { id: r.lastInsertRowid, code: formatCode('NH', r.lastInsertRowid) } });
    } catch (error) {
        fail(res, 500, error.message);
    }
});

/* POST /import/batches/:id/rows { rows:[{row, code, full_name, role, class_name, email, username}] } */
router.post('/import/batches/:id/rows', (req, res) => {
    try {
        const id = idOf(req);
        if (!id) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const batch = db.prepare('SELECT id, must_change_password FROM account_import_batches WHERE id = ?').get(id);
        if (!batch) return fail(res, 404, 'Không tìm thấy đợt nhập.');

        const rows = Array.isArray(req.body && req.body.rows) ? req.body.rows : null;
        if (!rows || !rows.length) return fail(res, 400, 'Không có dòng nào để tạo.');
        if (rows.length > MAX_IMPORT_CHUNK) return fail(res, 400, `Mỗi lần gửi tối đa ${MAX_IMPORT_CHUNK} dòng.`);

        const hasCode = db.prepare('SELECT 1 FROM users WHERE LOWER(code) = ?');
        const hasUser = db.prepare('SELECT 1 FROM users WHERE LOWER(username) = ?');
        const hasMail = db.prepare('SELECT 1 FROM users WHERE LOWER(email) = ?');
        const ins = db.prepare(`
            INSERT INTO users (username, password, role, full_name, class_name, email, code, status, must_change_password)
            VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)
        `);

        const results = rows.map((r) => {
            const row = Number(r.row);
            try {
                const role = ROLES.includes(r.role) ? r.role : null;
                const code = clean(r.code, 50);
                const full_name = clean(r.full_name, 100);
                const class_name = clean(r.class_name, 20).toUpperCase();
                const email = clean(r.email, 120);
                const username = clean(r.username || code, 50).toLowerCase().replace(/\s+/g, '');

                if (!role || !code || !full_name) return { row, status: 'failed', message: 'Thiếu họ tên, mã hoặc vai trò hợp lệ' };
                if (role === 'student' && !class_name) return { row, status: 'failed', message: 'Thiếu lớp của học sinh' };
                if (!USER_RE.test(username)) return { row, status: 'failed', message: 'Tên đăng nhập không hợp lệ' };
                if (email && !EMAIL_RE.test(email)) return { row, status: 'failed', message: 'Email không hợp lệ' };

                if (hasCode.get(code.toLowerCase()) || hasUser.get(username)) return { row, status: 'skipped', username };
                if (email && hasMail.get(email.toLowerCase())) return { row, status: 'failed', message: 'Email đã gắn với tài khoản khác' };

                const password = genPassword();
                ins.run(username, bcrypt.hashSync(password, 10), role, full_name, role === 'student' ? class_name : null, email || null, code, batch.must_change_password);
                return { row, status: 'created', username, password };
            } catch (e) {
                return { row, status: 'failed', message: uniqueMessage(e) || 'Lỗi khi xử lý dòng này' };
            }
        });

        res.status(200).json({ success: true, data: { results } });
    } catch (error) {
        fail(res, 500, error.message);
    }
});

module.exports = router;
