const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');
const { formatCode } = require('../db/notify');
const { deliver, enabled: mailEnabled, layout, absUrl } = require('../services/mailer');
const { CLASSES, CLASS_MESSAGE, normalizeClass } = require('../db/classes');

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
           CASE WHEN u.status IN ('locked', 'inactive') THEN 'inactive' ELSE 'active' END AS status, ${OPEN_LOANS} AS open_loans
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
        if (filter === 'inactive') where.push("u.status IN ('locked', 'inactive')");
        if (q) {
            const like = '%' + q.replace(/[\\%_]/g, '\\$&') + '%';
            where.push("(u.full_name LIKE ? ESCAPE '\\' OR COALESCE(u.class_name, '') LIKE ? ESCAPE '\\' OR u.username LIKE ? ESCAPE '\\' OR COALESCE(u.code, '') LIKE ? ESCAPE '\\' OR COALESCE(u.phone, '') LIKE ? ESCAPE '\\')");
            args.push(like, like, like, like, like);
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

/* =====================================================================================
   CẬP NHẬT HÀNG LOẠT QUA EXCEL: tải danh sách tài khoản về → sửa trong Excel → nạp lại, hệ thống tự cập nhật
   Khóa nhận dạng = Mã HS/GV (nếu tài khoản chưa có mã thì dùng Tên đăng nhập).
   Sửa được: Họ và tên, Lớp (học sinh), Email, Số điện thoại, Tên đăng nhập, Trạng thái. Không đổi vai trò, không tạo mới, không đụng mật khẩu.
   ===================================================================================== */
const MAX_BULK_ROWS = 3000;
const STATUS_TEXT = { active: 'Hoạt động', inactive: 'Ngừng hoạt động' };
const FIELD_LABEL = { full_name: 'Họ và tên', class_name: 'Lớp', email: 'Email', phone: 'Số điện thoại', username: 'Tên đăng nhập', status: 'Trạng thái' };
const foldVn = (s) => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();

const parseStatus = (v) => {
    const f = foldVn(v);
    if (['hoat dong', 'dang hoat dong', 'active', 'mo'].includes(f)) return 'active';
    if (['ngung hoat dong', 'khoa', 'da khoa', 'inactive', 'locked'].includes(f)) return 'inactive';
    return null;
};
const parseRoleText = (v) => {
    const f = foldVn(v);
    if (['hoc sinh', 'student', 'hs'].includes(f)) return 'student';
    if (['giao vien', 'teacher', 'gv'].includes(f)) return 'teacher';
    return null;
};

/* GET /api/admin/accounts/export?role=student|teacher&class=10A1 — toàn bộ tài khoản (không phân trang) để dựng tệp Excel */
router.get('/export', (req, res) => {
    try {
        const where = ["u.role IN ('student', 'teacher')"], args = [];
        if (['student', 'teacher'].includes(req.query.role)) { where.push('u.role = ?'); args.push(req.query.role); }
        const cls = normalizeClass(req.query.class);
        if (cls) { where.push('u.class_name = ?'); args.push(cls); }
        const rows = db.prepare(`
            SELECT u.code, u.full_name, u.role, u.class_name, u.email, u.phone, u.username,
                   CASE WHEN u.status IN ('locked', 'inactive') THEN 'inactive' ELSE 'active' END AS status
            FROM users u WHERE ${where.join(' AND ')}
            ORDER BY u.role DESC, u.class_name, u.full_name COLLATE NOCASE
        `).all(...args);
        res.status(200).json({ success: true, total: rows.length, classes: CLASSES, data: rows.map(r => ({ ...r, status_text: STATUS_TEXT[r.status] })) });
    } catch (error) {
        fail(res, 500, error.message);
    }
});

/* Kiểm tra từng dòng, KHÔNG ghi DB. Cột vắng mặt trong tệp (undefined) thì giữ nguyên; ô để trống thì xóa giá trị (email, số điện thoại). */
function checkBulkRows(rows) {
    const byCode = db.prepare("SELECT id FROM users WHERE LOWER(code) = ? AND role IN ('student', 'teacher')");
    const byUser = db.prepare("SELECT id FROM users WHERE LOWER(username) = ? AND role IN ('student', 'teacher')");
    const emailOwner = db.prepare('SELECT id FROM users WHERE LOWER(email) = ?');
    const userOwner = db.prepare('SELECT id FROM users WHERE LOWER(username) = ?');
    const seen = new Map(), emailSeen = new Map(), userSeen = new Map();

    return rows.map((r, i) => {
        const row = Number.isInteger(Number(r.row)) && Number(r.row) > 0 ? Number(r.row) : i + 1;
        const code = clean(r.code, 50), usernameIn = r.username === undefined ? undefined : clean(r.username, 50).toLowerCase();
        const out = { row, code, key: code || usernameIn || '', full_name: clean(r.full_name, 100), role: '', class_name: '', action: 'error', changes: [], issues: [], id: null };
        const err = (m) => out.issues.push(m);

        if (!code && !usernameIn) { err('Thiếu Mã HS/GV (hoặc Tên đăng nhập) để nhận dạng tài khoản'); return out; }
        const found = code ? byCode.get(code.toLowerCase()) : byUser.get(usernameIn);
        if (!found) { err(`Không tìm thấy tài khoản ${code ? 'mã ' + code : usernameIn}. Muốn thêm tài khoản mới hãy dùng “Nhập từ bảng tính”.`); return out; }
        const u = getManaged(found.id);
        const full = db.prepare('SELECT username FROM users WHERE id = ?').get(u.id);
        out.id = u.id; out.role = u.role; out.class_name = u.class_name || ''; out.full_name = out.full_name || u.full_name;
        if (seen.has(u.id)) { err(`Tài khoản này đã xuất hiện ở dòng ${seen.get(u.id)} trong tệp`); return out; }
        seen.set(u.id, row);

        const want = {};
        if (r.role !== undefined && clean(r.role, 30)) {
            const role = parseRoleText(r.role);
            if (!role) err('Vai trò không hợp lệ (Học sinh / Giáo viên)');
            else if (role !== u.role) err('Không đổi được vai trò của tài khoản');
        }
        if (r.full_name !== undefined) {
            const n = clean(r.full_name, 100);
            if (!n) err('Họ và tên không được để trống'); else want.full_name = n;
        }
        if (r.class_name !== undefined && u.role === 'student') {
            const raw = clean(r.class_name, 20), c = normalizeClass(raw);
            if (!raw) err('Học sinh phải có lớp');
            else if (c) want.class_name = c;
            else if (raw.toUpperCase() !== u.class_name) err(CLASS_MESSAGE);
        }
        if (r.email !== undefined) {
            const e = clean(r.email, 120);
            if (e && !EMAIL_RE.test(e)) err(`Email không hợp lệ: ${e}`);
            else {
                const o = e ? emailOwner.get(e.toLowerCase()) : null;
                if (o && o.id !== u.id) err('Email đã gắn với tài khoản khác');
                else if (e && emailSeen.has(e.toLowerCase()) && emailSeen.get(e.toLowerCase()) !== u.id) err('Email trùng với một dòng khác trong tệp');
                else { want.email = e || ''; if (e) emailSeen.set(e.toLowerCase(), u.id); }
            }
        }
        if (r.phone !== undefined) {
            const p = clean(r.phone, 20);
            if (p && !PHONE_RE.test(p)) err(`Số điện thoại không hợp lệ: ${p}`);
            else want.phone = p || '';
        }
        if (usernameIn !== undefined && code) {
            if (!USER_RE.test(usernameIn)) err('Tên đăng nhập không hợp lệ (3–50 ký tự a–z, 0–9, . - _)');
            else {
                const o = userOwner.get(usernameIn);
                if (o && o.id !== u.id) err('Tên đăng nhập đã được sử dụng');
                else if (userSeen.has(usernameIn) && userSeen.get(usernameIn) !== u.id) err('Tên đăng nhập trùng với một dòng khác trong tệp');
                else { want.username = usernameIn; userSeen.set(usernameIn, u.id); }
            }
        }
        if (r.status !== undefined && clean(r.status, 30)) {
            const s = parseStatus(r.status);
            if (!s) err('Trạng thái không hợp lệ (Hoạt động / Ngừng hoạt động)'); else want.status = s;
        }
        if (out.issues.length) return out;

        const cur = { full_name: u.full_name, class_name: u.class_name || '', email: u.email || '', phone: u.phone || '', username: full.username, status: u.status };
        Object.keys(want).forEach((f) => {
            if (want[f] !== cur[f]) out.changes.push({ field: f, label: FIELD_LABEL[f], from: f === 'status' ? STATUS_TEXT[cur[f]] : cur[f], to: f === 'status' ? STATUS_TEXT[want[f]] : want[f], value: want[f] });
        });
        out.action = out.changes.length ? 'update' : 'same';
        return out;
    });
}

const readBulkRows = (req, res) => {
    const rows = req.body && req.body.rows;
    if (!Array.isArray(rows) || !rows.length) { fail(res, 400, 'Tệp không có dòng dữ liệu nào.'); return null; }
    if (rows.length > MAX_BULK_ROWS) { fail(res, 400, `Mỗi lần cập nhật tối đa ${MAX_BULK_ROWS} dòng. Hãy tách tệp.`); return null; }
    return rows;
};

router.post('/bulk-update/preview', (req, res) => {
    try {
        const rows = readBulkRows(req, res); if (!rows) return;
        const data = checkBulkRows(rows);
        const n = (a) => data.filter(r => r.action === a).length;
        res.status(200).json({ success: true, data, summary: { total: data.length, update: n('update'), same: n('same'), error: n('error') } });
    } catch (error) {
        fail(res, 500, error.message);
    }
});

router.post('/bulk-update/commit', (req, res) => {
    try {
        const rows = readBulkRows(req, res); if (!rows) return;
        const checked = checkBulkRows(rows);
        const todo = checked.filter(r => r.action === 'update');
        if (!todo.length) return fail(res, 400, 'Không có thay đổi hợp lệ nào để cập nhật.');
        const COL = { full_name: 'full_name', class_name: 'class_name', email: 'email', phone: 'phone', username: 'username', status: 'status' };
        let updated = 0, failed = 0;
        const results = [];
        db.transaction(() => {
            for (const r of todo) {
                try {
                    const sets = [], args = [];
                    r.changes.forEach((c) => {
                        sets.push(`${COL[c.field]} = ?`);
                        args.push(c.field === 'status' ? (c.value === 'inactive' ? 'locked' : 'active') : (c.field === 'email' || c.field === 'phone' ? c.value || null : c.value));
                    });
                    db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...args, r.id);
                    updated++; results.push({ row: r.row, status: 'updated' });
                } catch (e) {
                    failed++; results.push({ row: r.row, status: 'failed', message: uniqueMessage(e) || 'Lỗi khi cập nhật dòng này' });
                }
            }
        })();
        res.status(200).json({
            success: true, updated, failed,
            same: checked.filter(r => r.action === 'same').length,
            skipped: checked.filter(r => r.action === 'error').length, results
        });
    } catch (error) {
        fail(res, 500, error.message);
    }
});

/* ---------- GET /api/admin/accounts/meta — danh sách lớp cho ô chọn lớp ---------- */
router.get('/meta', (req, res) => {
    try {
        // Cố định: khối 10, 11, 12 mỗi khối lớp A1 → A14 (xem db/classes.js)
        res.status(200).json({ success: true, classes: CLASSES });
    } catch (error) {
        fail(res, 500, error.message);
    }
});

/* ---------- GET /api/admin/accounts/template — tệp CSV mẫu ---------- */
router.get('/template', (req, res) => {
    const rows = [
        ['Mã HS/GV', 'Họ và tên', 'Vai trò', 'Lớp', 'Email', 'Số điện thoại', 'Tên đăng nhập'],
        ['HS10244', 'Nguyễn An', 'Học sinh', '11A1', 'an.nguyen@example.edu.vn', '0900000003', ''],
        ['GV0021', 'Trần Huy', 'Giáo viên', '', 'huy.gv@example.edu.vn', '0900000002', 'gv.huy']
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
        const class_raw = clean(b.class_name, 20);
        const class_name = normalizeClass(class_raw);
        const username = clean(b.username, 50).toLowerCase();
        const email = clean(b.email, 120);
        const phone = clean(b.phone, 20);
        const mode = ['generate', 'manual', 'email'].includes(b.password_mode) ? b.password_mode : 'generate';
        const mustChange = b.must_change_password === false ? 0 : 1;

        if (!ROLES.includes(role)) return fail(res, 400, 'Chọn vai trò.');
        if (!full_name) return fail(res, 400, 'Nhập họ và tên.');
        if (role === 'student' && !class_raw) return fail(res, 400, 'Chọn lớp của học sinh.');
        if (role === 'student' && !class_name) return fail(res, 400, CLASS_MESSAGE);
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

/* ---------- PUT /api/admin/accounts/:id — cập nhật họ tên / lớp / email / SĐT / trạng thái / ảnh thẻ ---------- */
router.put('/:id', (req, res) => {
    try {
        const id = idOf(req);
        if (!id) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const u = getManaged(id);
        if (!u) return fail(res, 404, 'Không tìm thấy tài khoản.');

        const b = req.body || {};
        const full_name = clean(b.full_name, 100);
        const email = clean(b.email, 120);
        // Không gửi phone thì giữ nguyên SĐT hiện có; gửi chuỗi rỗng thì xóa
        const phone = b.phone === undefined ? (u.phone || '') : clean(b.phone, 20);
        const status = b.status === undefined ? u.status : String(b.status);
        if (!full_name) return fail(res, 400, 'Họ và tên không được để trống.');
        if (email && !EMAIL_RE.test(email)) return fail(res, 400, 'Email không hợp lệ.');
        if (phone && !PHONE_RE.test(phone)) return fail(res, 400, 'Số điện thoại không hợp lệ.');
        if (!['active', 'inactive'].includes(status)) return fail(res, 400, 'Trạng thái không hợp lệ.');

        let class_name = u.class_name;
        if (u.role === 'student' && b.class_name) {
            const c = normalizeClass(b.class_name);
            // Giữ nguyên được lớp cũ nằm ngoài danh sách (dữ liệu trước đây); đổi sang lớp mới thì phải thuộc danh sách
            if (c) class_name = c;
            else if (clean(b.class_name, 20).toUpperCase() !== u.class_name) return fail(res, 400, CLASS_MESSAGE);
        }

        const photo = b.id_photo ? saveIdPhoto(b.id_photo) : null;
        // Cột users.status trong DB chỉ cho 'active' | 'locked' (CHECK ở database.js); giao diện dùng 'inactive' = 'locked'
        db.prepare(`
            UPDATE users SET full_name = ?, email = ?, phone = ?, status = ?, class_name = ?, id_photo = COALESCE(?, id_photo)
            WHERE id = ?
        `).run(full_name, email || null, phone || null, status === 'inactive' ? 'locked' : 'active', u.role === 'student' ? class_name : null, photo, id);

        res.status(200).json({ success: true });
    } catch (error) {
        const dup = uniqueMessage(error);
        if (dup) return fail(res, 409, dup);
        fail(res, error.status || 500, error.message);
    }
});

/* ---------- POST /api/admin/accounts/:id/reset-password  { method: generate|manual|email, password } ---------- */
router.post('/:id/reset-password', async (req, res) => {
    try {
        const id = idOf(req);
        if (!id) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const u = getManaged(id);
        if (!u) return fail(res, 404, 'Không tìm thấy tài khoản.');

        const method = String((req.body || {}).method || 'generate');
        if (method === 'email') {
            // Gửi mật khẩu tạm qua kênh email hệ thống. Chỉ đổi mật khẩu sau khi thư gửi thành công, tránh người dùng bị khóa mà không nhận được mật khẩu.
            if (!mailEnabled('system')) return fail(res, 400, 'Hệ thống chưa cấu hình gửi email. Chọn cách khác để cấp lại mật khẩu.', 'EMAIL_UNAVAILABLE');
            if (!u.email) return fail(res, 400, 'Tài khoản này chưa có email. Hãy cập nhật email hoặc chọn cách khác để cấp lại mật khẩu.', 'EMAIL_UNAVAILABLE');
            const temp = genPassword();
            const url = absUrl('/login');
            const sent = await deliver({ channel: 'system', to: u.email, subject: 'Mật khẩu tạm thời mới cho tài khoản STEM Lab',
                text: `Xin chào ${u.full_name},\n\nQuản lý phòng STEM đã cấp lại mật khẩu cho tài khoản của bạn.\nTên đăng nhập: ${u.username}\nMật khẩu tạm thời: ${temp}\n\nBạn phải đổi mật khẩu ở lần đăng nhập đầu tiên. Mật khẩu cũ không còn dùng được.${url ? '\n\nĐăng nhập: ' + url : ''}`,
                html: layout({ heading: 'Mật khẩu tạm thời mới', paragraphs: [`Xin chào ${u.full_name},`, `Quản lý phòng STEM đã cấp lại mật khẩu cho tài khoản của bạn.\nTên đăng nhập: ${u.username}`, 'Mật khẩu tạm thời:'],
                    code: temp, button: url ? { url, label: 'Đăng nhập' } : null }) });
            if (!sent.ok) return fail(res, 502, 'Không gửi được email. Mật khẩu chưa bị thay đổi; hãy kiểm tra địa chỉ email của tài khoản hoặc chọn cách khác.', 'EMAIL_FAILED');
            db.prepare('UPDATE users SET password = ?, must_change_password = 1 WHERE id = ?').run(bcrypt.hashSync(temp, 10), id);
            return res.status(200).json({ success: true, data: {} });
        }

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

/* =================== KẾT THÚC NĂM HỌC ===================
   Lớp 12 ra trường → xóa tài khoản · lớp 10 → 11 · lớp 11 → 12 (giữ nguyên số lớp, vd 10A3 → 11A3).
   Học sinh mới thêm sau bằng "Nhập từ bảng tính" (chạy SAU bước này để không bị lên lớp nhầm). */
db.exec(`
  CREATE TABLE IF NOT EXISTS school_year_rollovers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    label TEXT,
    graduated_deleted INTEGER DEFAULT 0,
    graduated_locked INTEGER DEFAULT 0,
    graduated_skipped INTEGER DEFAULT 0,
    promoted_10 INTEGER DEFAULT 0,
    promoted_11 INTEGER DEFAULT 0,
    backup_file TEXT,
    created_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
`);
const CLASS_RE = /^(10|11|12)A(\d{1,2})$/;
const RECENT_DAYS = 60;

function planYearEnd() {
    const students = db.prepare(`${USER_SELECT} WHERE u.role = 'student' ORDER BY u.class_name, u.full_name`).all();
    const plan = { graduating: [], blocked: [], p10: [], p11: [], invalid: [] };
    for (const u of students) {
        const m = CLASS_RE.exec(String(u.class_name || '').trim().toUpperCase());
        if (!m) { plan.invalid.push(u); continue; }
        if (m[1] === '12') (u.open_loans > 0 ? plan.blocked : plan.graduating).push(u);
        else if (m[1] === '11') plan.p11.push({ ...u, to: `12A${m[2]}` });
        else plan.p10.push({ ...u, to: `11A${m[2]}` });
    }
    return plan;
}
const lastRollover = () => db.prepare('SELECT id, label, created_at FROM school_year_rollovers ORDER BY id DESC LIMIT 1').get() || null;
const slim = (u) => ({ id: u.id, code: u.code, full_name: u.full_name, class_name: u.class_name, status: u.status, open_loans: u.open_loans });

/* GET /year-end/preview — xem trước, chưa thay đổi gì */
router.get('/year-end/preview', (req, res) => {
    try {
        const p = planYearEnd();
        res.status(200).json({
            success: true,
            data: {
                graduating: p.graduating.map(slim), blocked: p.blocked.map(slim), invalid: p.invalid.map(slim),
                promote10: p.p10.length, promote11: p.p11.length,
                last_run: lastRollover(), recent_days: RECENT_DAYS
            }
        });
    } catch (error) { fail(res, 500, error.message); }
});

/* POST /year-end/commit { label, expect: { graduating, promote10, promote11 }, force? } */
router.post('/year-end/commit', async (req, res) => {
    try {
        const b = req.body || {};
        const label = clean(b.label, 40);
        if (!label) return fail(res, 400, 'Nhập tên năm học vừa kết thúc (ví dụ 2025-2026).');
        const plan = planYearEnd();
        const e = b.expect || {};
        if (Number(e.graduating) !== plan.graduating.length || Number(e.promote10) !== plan.p10.length || Number(e.promote11) !== plan.p11.length) {
            return fail(res, 409, 'Danh sách học sinh đã thay đổi từ lúc xem trước. Hãy tải lại trang và xem lại.', 'STALE');
        }
        const last = lastRollover();
        if (last && !b.force) {
            const days = db.prepare("SELECT julianday('now') - julianday(?) AS d").get(last.created_at).d;
            if (days < RECENT_DAYS) return fail(res, 409, `Đã chuyển năm học “${last.label}” cách đây ${Math.floor(days)} ngày. Chạy lại sẽ cho học sinh lên lớp lần nữa. Chỉ tiếp tục nếu bạn chắc chắn.`, 'RECENT_RUN');
        }

        // Sao lưu cơ sở dữ liệu trước khi xóa (không hoàn tác được)
        const dir = path.join(path.dirname(db.name), 'backups');
        fs.mkdirSync(dir, { recursive: true });
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const backupFile = path.join(dir, `truoc-chuyen-nam-hoc-${stamp}.db`);
        await db.backup(backupFile);

        const delOne = db.transaction((id) => {
            db.prepare('DELETE FROM notifications WHERE user_id = ?').run(id);
            db.prepare('DELETE FROM forum_likes WHERE user_id = ?').run(id);
            db.prepare('DELETE FROM forum_saves WHERE user_id = ?').run(id);
            db.prepare('DELETE FROM users WHERE id = ?').run(id);
        });
        let deleted = 0, locked = 0;
        const setClass = db.prepare('UPDATE users SET class_name = ? WHERE id = ?');
        db.transaction(() => {
            for (const u of plan.graduating) {
                try { delOne(u.id); deleted++; }
                catch (err) {
                    if (!/FOREIGN KEY/i.test(err.message)) throw err;
                    // Đã có lịch sử mượn / đặt phòng / bài viết → giữ lịch sử, chỉ khóa tài khoản
                    db.prepare("UPDATE users SET status = 'locked' WHERE id = ?").run(u.id); locked++;
                }
            }
            for (const u of plan.p11) setClass.run(u.to, u.id);
            for (const u of plan.p10) setClass.run(u.to, u.id);
            db.prepare(`INSERT INTO school_year_rollovers (label, graduated_deleted, graduated_locked, graduated_skipped, promoted_10, promoted_11, backup_file, created_by)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(label, deleted, locked, plan.blocked.length, plan.p10.length, plan.p11.length, path.basename(backupFile), req.session && req.session.user ? req.session.user.id : null);
        })();
        res.status(200).json({
            success: true,
            data: { deleted, locked, skipped: plan.blocked.length, promoted10: plan.p10.length, promoted11: plan.p11.length, invalid: plan.invalid.length, backup: path.basename(backupFile) }
        });
    } catch (error) { console.error('[year-end]', error.message); fail(res, 500, 'Không chuyển được năm học: ' + error.message); }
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

/* POST /import/batches/:id/rows { rows:[{row, code, full_name, role, class_name, email, phone, username}] } */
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
            INSERT INTO users (username, password, role, full_name, class_name, email, phone, code, status, must_change_password)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)
        `);

        const results = rows.map((r) => {
            const row = Number(r.row);
            try {
                const role = ROLES.includes(r.role) ? r.role : null;
                const code = clean(r.code, 50);
                const full_name = clean(r.full_name, 100);
                const class_raw = clean(r.class_name, 20);
                const class_name = normalizeClass(class_raw);
                const email = clean(r.email, 120);
                const phone = clean(r.phone, 20);
                const username = clean(r.username || code, 50).toLowerCase().replace(/\s+/g, '');

                if (!role || !code || !full_name) return { row, status: 'failed', message: 'Thiếu họ tên, mã hoặc vai trò hợp lệ' };
                if (role === 'student' && !class_raw) return { row, status: 'failed', message: 'Thiếu lớp của học sinh' };
                if (role === 'student' && !class_name) return { row, status: 'failed', message: 'Lớp không hợp lệ (10A1–12A14)' };
                if (!USER_RE.test(username)) return { row, status: 'failed', message: 'Tên đăng nhập không hợp lệ' };
                if (email && !EMAIL_RE.test(email)) return { row, status: 'failed', message: 'Email không hợp lệ' };
                if (phone && !PHONE_RE.test(phone)) return { row, status: 'failed', message: 'Số điện thoại không hợp lệ' };

                if (hasCode.get(code.toLowerCase()) || hasUser.get(username)) return { row, status: 'skipped', username };
                if (email && hasMail.get(email.toLowerCase())) return { row, status: 'failed', message: 'Email đã gắn với tài khoản khác' };

                const password = genPassword();
                ins.run(username, bcrypt.hashSync(password, 10), role, full_name, role === 'student' ? class_name : null, email || null, phone || null, code, batch.must_change_password);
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
