/* ===== accounts_import_core.js — logic thuần cho trang Nhập tài khoản từ bảng tính =====
 * Không đụng DOM, không gọi mạng → dễ kiểm thử. Xuất ra window.AccountsImportCore (hoặc module.exports trong Node).
 *
 * Quy ước: "rows" là mảng các hàng của sheet (mảng 2 chiều, chuỗi), hàng 0 = dòng 1 trong Excel.
 */
(function (root) {
    'use strict';

    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const PHONE_RE = /^[0-9+\s().-]{8,20}$/;
    const USER_RE = /^[a-z0-9._-]{3,50}$/;

    // Bỏ dấu tiếng Việt, chữ thường, chỉ giữ a-z0-9
    const slug = (s) => String(s == null ? '' : s)
        .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd').replace(/Đ/g, 'D')
        .toLowerCase().replace(/[^a-z0-9]/g, '');

    const clean = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();

    // Lớp của trường: 10A1–10A14, 11A1–11A14, 12A1–12A14 ("10a1", "10 A01" → "10A1"); không hợp lệ → ''
    function normalizeClass(raw) {
        const m = /^(10|11|12)A0?(\d{1,2})$/.exec(String(raw == null ? '' : raw).toUpperCase().replace(/[\s._\-\/]/g, ''));
        return m && Number(m[2]) >= 1 && Number(m[2]) <= 14 ? `${m[1]}A${Number(m[2])}` : '';
    }

    // 0 → A, 25 → Z, 26 → AA
    function colLetter(i) {
        let n = i + 1, s = '';
        while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
        return s;
    }

    /* ---------- Cột ---------- */
    const FIELDS = [
        { key: 'code',     label: 'Mã HS/GV',      required: true,  aliases: ['mahsgv', 'mahs', 'magv', 'mahocsinh', 'magiaovien', 'mahsvagv', 'ma', 'code', 'id'] },
        { key: 'name',     label: 'Họ và tên',     required: true,  aliases: ['hovaten', 'hoten', 'tenhocsinh', 'hotenhocsinh', 'ten', 'fullname', 'name'] },
        { key: 'role',     label: 'Vai trò',       required: true,  aliases: ['vaitro', 'doituong', 'loai', 'role'] },
        { key: 'class',    label: 'Lớp',           required: false, aliases: ['lop', 'tenlop', 'class'] },
        { key: 'email',    label: 'Email',         required: false, aliases: ['email', 'thudientu', 'mail'] },
        { key: 'phone',    label: 'Số điện thoại', required: false, aliases: ['sodienthoai', 'dienthoai', 'sdt', 'sodt', 'phone', 'tel'] },
        { key: 'username', label: 'Tên đăng nhập', required: false, aliases: ['tendangnhap', 'taikhoan', 'username', 'user'] }
    ];

    // Gợi ý cột theo hàng tiêu đề → { code: 0, name: 1, ... } (-1 nếu không thấy)
    function detectColumns(headerRow) {
        const heads = (headerRow || []).map(slug);
        const used = new Set();
        const map = {};
        FIELDS.forEach((f) => {
            let idx = -1;
            for (const alias of f.aliases) {            // ưu tiên alias đứng trước (khớp chính xác hơn)
                const i = heads.findIndex((h, k) => h === alias && !used.has(k));
                if (i !== -1) { idx = i; break; }
            }
            map[f.key] = idx;
            if (idx !== -1) used.add(idx);
        });
        return map;
    }

    // Số cột cần liệt kê trong ô chọn = cột rộng nhất của vùng dữ liệu
    function columnOptions(rows, headerIndex) {
        let width = 0;
        rows.forEach((r) => { if (r.length > width) width = r.length; });
        const head = rows[headerIndex] || [];
        const out = [];
        for (let i = 0; i < width; i++) {
            const name = clean(head[i]);
            out.push({ index: i, letter: colLetter(i), name, label: `${colLetter(i)} — ${name || '(cột trống)'}` });
        }
        return out;
    }

    /* ---------- Vai trò ---------- */
    const ROLE_MAP = {
        hocsinh: 'student', hs: 'student', student: 'student',
        giaovien: 'teacher', gv: 'teacher', teacher: 'teacher', giaoviencn: 'teacher'
    };
    const parseRole = (v) => ROLE_MAP[slug(v)] || null;

    /* ---------- Dòng dữ liệu ---------- */
    // Trả về các dòng sau hàng tiêu đề, bỏ dòng trống hoàn toàn. Mỗi dòng: { row (số dòng trong Excel), cells }
    function dataRows(rows, headerIndex) {
        const out = [];
        for (let i = headerIndex + 1; i < rows.length; i++) {
            const cells = rows[i] || [];
            if (cells.some((c) => clean(c) !== '')) out.push({ row: i + 1, cells });
        }
        return out;
    }

    /* ---------- Kiểm tra ----------
     * mapping: { code, name, role, class, email, phone, username } → chỉ số cột (hoặc -1)
     * existing (tuỳ chọn, từ máy chủ): { codes:[], usernames:[], emails:[] }
     * Trả { rows:[{row, code, full_name, role, class_name, email, phone, username, status, issues:[{kind,title,hint}]}], summary }
     *   status: 'ok' | 'error' | 'exists'
     */
    function validate(data, mapping, existing) {
        const get = (cells, key) => (mapping[key] >= 0 ? clean(cells[mapping[key]]) : '');
        const ex = {
            codes: new Set(((existing && existing.codes) || []).map((s) => String(s).toLowerCase())),
            usernames: new Set(((existing && existing.usernames) || []).map((s) => String(s).toLowerCase())),
            emails: new Set(((existing && existing.emails) || []).map((s) => String(s).toLowerCase()))
        };

        const rows = data.map(({ row, cells }) => {
            const code = get(cells, 'code');
            const full_name = get(cells, 'name');
            const roleRaw = get(cells, 'role');
            const role = parseRole(roleRaw);
            const class_raw = get(cells, 'class');
            const class_name = normalizeClass(class_raw) || class_raw.toUpperCase();
            const class_bad = !!class_raw && !normalizeClass(class_raw);
            const email = get(cells, 'email');
            const phone = get(cells, 'phone');
            const usernameRaw = get(cells, 'username');
            const username = (usernameRaw || code).toLowerCase().replace(/\s+/g, '');
            return { row, code, full_name, role, role_raw: roleRaw, class_name, class_bad, email, phone, username, username_given: !!usernameRaw, status: 'ok', issues: [] };
        });

        // Trùng ngay trong tệp: giữ dòng đầu, báo lỗi các dòng sau
        const seenCode = new Map(), seenUser = new Map(), seenEmail = new Map();

        rows.forEach((r) => {
            const err = (title, hint) => r.issues.push({ kind: 'error', title, hint });
            const exists = (title, hint) => r.issues.push({ kind: 'exists', title, hint });

            if (!r.full_name) err('Thiếu họ và tên', 'Bổ sung trong tệp nguồn');
            if (!r.code) err('Thiếu mã HS/GV', 'Bổ sung trong tệp nguồn');
            if (!r.role) {
                err(r.role_raw ? 'Vai trò không hợp lệ' : 'Thiếu vai trò', 'Chỉ nhận Học sinh / Giáo viên');
            } else if (r.role === 'student' && !r.class_name) {
                err('Thiếu lớp của học sinh', 'Điền lớp trong tệp nguồn');
            } else if (r.role === 'student' && r.class_bad) {
                err(`Lớp không hợp lệ: ${r.class_name}`, 'Chỉ có lớp 10A1–10A14, 11A1–11A14, 12A1–12A14');
            }
            if (r.email && !EMAIL_RE.test(r.email)) err(`Email không hợp lệ: ${r.email}`, 'Sửa hoặc để trống');
            if (r.phone && !PHONE_RE.test(r.phone)) err(`Số điện thoại không hợp lệ: ${r.phone}`, 'Dùng 8–20 ký tự: số, +, dấu cách, ( ) . -; hoặc để trống');
            if (r.username && !USER_RE.test(r.username)) {
                err('Tên đăng nhập không hợp lệ', 'Dùng 3–50 ký tự a–z, 0–9, dấu chấm, gạch ngang hoặc gạch dưới');
            }

            const ck = r.code.toLowerCase(), uk = r.username, ek = r.email.toLowerCase();
            let dupCode = false;
            if (ck) {
                if (seenCode.has(ck)) { dupCode = true; err(`Mã ${r.code} trùng với dòng ${seenCode.get(ck)}`, 'Mỗi người dùng chỉ một dòng'); }
                else seenCode.set(ck, r.row);
            }
            if (uk && !dupCode) {
                if (seenUser.has(uk)) err(`Tên đăng nhập ${r.username} trùng với dòng ${seenUser.get(uk)}`, 'Đổi tên đăng nhập trong tệp nguồn');
                else seenUser.set(uk, r.row);
            }
            if (ek) {
                if (seenEmail.has(ek)) err(`Email trùng với dòng ${seenEmail.get(ek)}`, 'Mỗi tài khoản dùng một email riêng');
                else seenEmail.set(ek, r.row);
            }

            // Đã có trong hệ thống (chỉ xét khi dòng không lỗi dữ liệu)
            if (!r.issues.length) {
                if (ck && ex.codes.has(ck)) exists(r.role === 'teacher' ? 'Mã giáo viên đã có tài khoản' : 'Mã học sinh đã có tài khoản', 'Không ghi đè');
                else if (uk && ex.usernames.has(uk)) exists('Tên đăng nhập đã được dùng', 'Không ghi đè');
                else if (ek && ex.emails.has(ek)) err('Email đã gắn với tài khoản khác', 'Sửa email trong tệp nguồn');
            }

            r.status = r.issues.some((i) => i.kind === 'error') ? 'error' : (r.issues.length ? 'exists' : 'ok');
        });

        const ok = rows.filter((r) => r.status === 'ok');
        return {
            rows,
            summary: {
                read: rows.length,
                ready: ok.length,
                students: ok.filter((r) => r.role === 'student').length,
                teachers: ok.filter((r) => r.role === 'teacher').length,
                errors: rows.filter((r) => r.status === 'error').length,
                exists: rows.filter((r) => r.status === 'exists').length
            }
        };
    }

    /* ---------- CSV tải xuống ---------- */
    // Chống chèn công thức khi mở bằng Excel (=, +, -, @ ở đầu ô). Không dùng cho cột mật khẩu.
    const csvSafe = (v) => { const s = String(v == null ? '' : v); return /^[=+\-@\t\r]/.test(s) ? "'" + s : s; };
    const csvCell = (v) => { const s = String(v == null ? '' : v); return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    function toCsv(header, lines) {
        return '\ufeff' + [header, ...lines].map((l) => l.map(csvCell).join(',')).join('\r\n');
    }

    const api = { normalizeClass, slug, clean, colLetter, FIELDS, detectColumns, columnOptions, parseRole, dataRows, validate, csvSafe, toCsv };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.AccountsImportCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
