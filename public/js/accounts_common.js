/* ===== accounts_common.js — tiện ích dùng chung cho 3 trang Tài khoản =====
 * Nạp sau app-shell.js, trước file riêng của trang. Xuất ra window.AccountsUI.
 *
 * API backend mà các trang gọi (xem docs/accounts-api.md):
 *   GET    /api/admin/accounts?filter=all|student|teacher|inactive&q=&page=
 *   GET    /api/admin/accounts/meta
 *   POST   /api/admin/accounts
 *   PUT    /api/admin/accounts/:id
 *   POST   /api/admin/accounts/:id/reset-password
 *   DELETE /api/admin/accounts/:id
 *   GET    /api/admin/accounts/template
 */
(function () {
    'use strict';

    const API = '/api/admin/accounts';

    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));

    const ROLE_TEXT = { student: 'Học sinh', teacher: 'Giáo viên' };

    // "Học sinh · 11A1" / "Giáo viên"
    const roleLabel = (u) => (u.role === 'student' && u.class_name)
        ? `${ROLE_TEXT.student} · ${u.class_name}` : (ROLE_TEXT[u.role] || u.role || '');

    // Gọi API JSON. Ném Error(message) để hiển thị; 401/403 → về trang đăng nhập (giống các trang admin khác).
    async function api(url, { method = 'GET', body } = {}) {
        const init = { method, credentials: 'same-origin', headers: {} };
        if (body !== undefined) {
            init.headers['Content-Type'] = 'application/json';
            init.body = JSON.stringify(body);
        }
        let res;
        try {
            res = await fetch(url, init);
        } catch (e) {
            throw new Error('Không kết nối được máy chủ. Vui lòng thử lại.');
        }
        if (res.status === 401 || res.status === 403) {
            window.location.href = '/login';
            throw new Error('Phiên đăng nhập đã hết hạn.');
        }
        let data = null;
        try { data = await res.json(); } catch (e) { /* không phải JSON */ }
        if (!res.ok || !data || data.success === false) {
            const err = new Error((data && data.message) || 'Không thể thực hiện lúc này. Vui lòng thử lại.');
            err.status = res.status;
            err.code = data && data.code;
            throw err;
        }
        return data;
    }

    // File → data URL (gửi ảnh thẻ trong JSON giống trang Kho thiết bị)
    const fileToDataUrl = (file) => new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(new Error('Không đọc được tệp ảnh.'));
        r.readAsDataURL(file);
    });

    const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');

    // Danh sách lớp cho ô chọn lớp (lấy 1 lần, lỗi thì trả mảng rỗng)
    let metaPromise = null;
    const loadMeta = () => {
        if (!metaPromise) {
            metaPromise = api(`${API}/meta`)
                .then((d) => ({ classes: Array.isArray(d.classes) ? d.classes : [] }))
                .catch(() => { metaPromise = null; return { classes: [] }; });
        }
        return metaPromise;
    };

    // Bỏ dấu tiếng Việt, chữ thường, chỉ giữ a-z0-9
    const slug = (s) => String(s || '')
        .normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/đ/g, 'd').replace(/Đ/g, 'D')
        .toLowerCase().replace(/[^a-z0-9]/g, '');

    // Gợi ý tên đăng nhập: học sinh "11a1.nguyenan", giáo viên "gv.huy" (từ cuối của họ tên)
    function suggestUsername({ role, full_name, class_name }) {
        const words = String(full_name || '').trim().split(/\s+/).filter(Boolean);
        if (!words.length) return '';
        if (role === 'teacher') return 'gv.' + slug(words[words.length - 1]);
        const cls = slug(class_name);
        return (cls ? cls + '.' : '') + slug(words.join(''));
    }

    window.AccountsUI = { API, esc, roleLabel, api, fileToDataUrl, fmtSize, loadMeta, slug, suggestUsername, ROLE_TEXT };
})();
