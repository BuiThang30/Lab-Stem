/* ===== request_utils.js — hàm dùng chung cho trang Yêu cầu (danh sách + chi tiết) ===== */
(function () {
    'use strict';

    const pad = (n) => String(n).padStart(2, '0');

    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));

    // 'YYYY-MM-DD' -> 'DD/MM/YYYY' (cắt chuỗi, không qua Date để khỏi lệch múi giờ)
    const fmtDate = (d) => {
        const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '');
        return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
    };

    // 'YYYY-MM-DD HH:MM:SS' (UTC của SQLite) -> 'DD/MM/YYYY · HH:MM' giờ máy người dùng
    const fmtDateTime = (str) => {
        if (!str) return '';
        const t = new Date(String(str).replace(' ', 'T') + 'Z');
        if (isNaN(t)) return '';
        return `${pad(t.getDate())}/${pad(t.getMonth() + 1)}/${t.getFullYear()} · ${pad(t.getHours())}:${pad(t.getMinutes())}`;
    };

    // '2026-10-26','2026-10-30' -> '26 – 30/10/2026' (cùng tháng) hoặc đầy đủ
    const fmtRange = (from, to) => {
        if (from && to) {
            if (from === to) return fmtDate(to);
            if (from.slice(0, 7) === to.slice(0, 7)) return `${from.slice(8, 10)} – ${fmtDate(to)}`;
            return `${fmtDate(from)} – ${fmtDate(to)}`;
        }
        if (to) return `Hạn trả ${fmtDate(to)}`;
        return fmtDate(from);
    };

    const hm = (t) => String(t || '').slice(0, 5);

    const ROLE = { student: 'Học sinh', teacher: 'Giáo viên', admin: 'Quản trị viên' };
    const personLine = (r) => [ROLE[r.role] || '', r.role === 'student' ? r.class_name : ''].filter(Boolean).join(' · ');

    const STATUS = {
        pending:   ['Chờ duyệt',  'badge-warning'],
        approved:  ['Đã duyệt',   'badge-success'],
        rejected:  ['Đã từ chối', 'badge-error'],
        borrowing: ['Đang mượn',  'badge-info'],
        returned:  ['Đã trả',     'badge-success'],
        overdue:   ['Quá hạn',    'badge-error'],
        cancelled: ['Đã hủy',     'badge-neutral'],
        finished:  ['Hoàn tất',   'badge-success']
    };
    const badge = (status) => {
        const [label, cls] = STATUS[status] || [status, 'badge-neutral'];
        return `<span class="${cls}">${esc(label)}</span>`;
    };

    const ICON_CHECK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12.5 3 3 5-6"/></svg>';
    const ICON_WARN = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 8v5M12 16h.01"/></svg>';
    const ICON_CLOSE = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/></svg>';

    // Gọi API, tự chuyển về /login nếu hết phiên hoặc sai quyền
    const api = async (url, method = 'GET', body) => {
        const res = await fetch(url, {
            method,
            headers: body ? { 'Content-Type': 'application/json' } : undefined,
            body: body ? JSON.stringify(body) : undefined
        });
        if (res.status === 401 || res.status === 403) { window.location.href = '/login'; return { ok: false, status: res.status, data: {} }; }
        let data = {};
        try { data = await res.json(); } catch (e) { /* bỏ qua */ }
        return { ok: res.ok, status: res.status, data };
    };

    window.ReqUtil = { esc, fmtDate, fmtDateTime, fmtRange, hm, personLine, badge, api, ICON_CHECK, ICON_WARN, ICON_CLOSE };
})();
