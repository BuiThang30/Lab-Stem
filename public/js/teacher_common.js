/* ===== teacher_common.js — tiện ích cho các trang giáo viên ===== */
(function () {
    'use strict';
    const { esc, fmtDate, fmtDateTime, api } = window.ReqUtil;
    const $ = id => document.getElementById(id);
    const labels = { pending: 'Chờ duyệt', approved: 'Đã xác nhận', rejected: 'Đã từ chối', finished: 'Đã kết thúc',
        borrowing: 'Đang mượn', returned: 'Đã trả', overdue: 'Quá hạn', cancelled: 'Đã hủy', draft: 'Chưa hoàn tất', completed: 'Đã hoàn tất' };
    const badge = status => `<span class="teacher-badge ${esc(status)}">${esc(labels[status] || status)}</span>`;
    const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const addDays = (date, n) => { const d = new Date(date + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
    const monday = date => addDays(date, -((new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7));
    const message = (text, error = false) => {
        const el = $('page-message');
        el.textContent = text;
        el.hidden = !text;
        el.classList.toggle('error', error);
        el.setAttribute('role', error ? 'alert' : 'status');
        if (error) el.focus();
    };
    const request = async (url, method, body) => {
        const result = await api(url, method, body);
        if (!result.ok || !result.data.success) throw new Error(result.data.message || result.data.error || 'Không tải được dữ liệu. Vui lòng thử lại.');
        return result.data;
    };
    const load = async fn => {
        try { await fn(); } catch (error) {
            message(error.message || 'Mất kết nối. Vui lòng thử lại.', true);
            const retry = document.createElement('button');
            retry.className = 'btn-secondary'; retry.type = 'button'; retry.textContent = 'Thử lại';
            retry.addEventListener('click', () => { message(''); load(fn); });
            $('page-message').append(' ', retry);
        }
    };
    const empty = text => `<p class="teacher-empty">${esc(text)}</p>`;
    const bookingCard = b => `<article class="card">${badge(b.status)}<h3>${esc(b.lesson_name || b.purpose)}</h3>
        <p>${fmtDate(b.usage_date)} · ${esc(b.start_time)} – ${esc(b.end_time)}</p><p>${esc(b.room_name)}</p>
        <p>${esc(document.getElementById('shell-fullname').textContent)}${b.class_name ? ' · Lớp ' + esc(b.class_name) : ''}</p>
        <button type="button" class="btn-secondary" data-booking="${b.id}">Xem buổi học</button></article>`;
    const bookingDetail = b => Dialog.open({ title: b.lesson_name || 'Chi tiết sử dụng phòng', subtitle: `PD-${String(b.id).padStart(4, '0')} · ${labels[b.status]}`,
        fields: [{ type: 'info', rows: [
            { label: 'Phòng', value: b.room_name }, { label: 'Thời gian', value: `${fmtDate(b.usage_date)} · ${b.start_time} – ${b.end_time}` },
            { label: 'Lớp', value: b.class_name || 'Không đăng kèm lịch học' }, { label: 'Tổ / nhóm', value: b.subject_group || '—' }, { label: 'Số học sinh', value: b.attendees || '—' }, { label: 'Mục đích', value: b.purpose },
            { label: 'Phản hồi quản lý', value: b.reject_reason || b.admin_note || 'Chưa có phản hồi' }
        ] }], cancelLabel: 'Đóng' });
    const materialCard = m => `<article class="card teacher-material-card"><div class="teacher-inline teacher-file-icon"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5"/></svg><span class="teacher-badge format">${esc(m.format)}</span></div><h3>${esc(m.title)}</h3>
        <small>${esc(m.author_name)} · Cập nhật ${fmtDate(m.created_at)}</small><p>${esc(m.description || m.lesson_name || 'Tài liệu học tập STEM')}</p>
        <div class="teacher-actions">${m.url && /^https?:\/\//i.test(m.url)
            ? `<a class="btn-secondary" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">Mở liên kết</a>`
            : `<a class="btn-secondary" href="/api/materials/${m.id}/download">Tải xuống</a>`}${m.mine ? `<button type="button" class="btn-secondary forum-delete" data-delete-material="${m.id}">Xóa</button>` : ''}</div>
        <button class="icon-btn teacher-save-material" type="button" data-save="${m.id}" aria-label="${m.saved ? 'Bỏ lưu tài liệu' : 'Lưu tài liệu'}" aria-pressed="${Boolean(m.saved)}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z"/></svg></button></article>`;

    const sidebar = document.querySelector('.sidebar');
    sidebar.id = 'teacher-navigation';
    const toggle = document.createElement('button');
    toggle.className = 'icon-btn mobile-nav-toggle'; toggle.type = 'button';
    toggle.setAttribute('aria-label', 'Mở menu điều hướng'); toggle.setAttribute('aria-controls', sidebar.id); toggle.setAttribute('aria-expanded', 'false');
    toggle.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h16"/></svg>';
    document.querySelector('.top-bar').prepend(toggle);
    const close = document.createElement('button');
    close.type = 'button'; close.className = 'btn-secondary mobile-nav-toggle'; close.textContent = 'Đóng menu';
    sidebar.prepend(close);
    const setNav = open => { document.body.classList.toggle('nav-open', open); toggle.setAttribute('aria-expanded', String(open)); (open ? close : toggle).focus(); };
    toggle.addEventListener('click', () => setNav(!document.body.classList.contains('nav-open')));
    close.addEventListener('click', () => setNav(false));
    document.addEventListener('click', e => {
        if (document.body.classList.contains('nav-open') && !sidebar.contains(e.target) && !toggle.contains(e.target)) setNav(false);
    });
    document.addEventListener('keydown', e => {
        const logout = $('logout-overlay');
        if (!logout.hidden) {
            if (e.key === 'Tab') {
                const buttons = [...logout.querySelectorAll('button:not([disabled])')];
                const first = buttons[0], last = buttons[buttons.length - 1];
                if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
                else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
            }
            return;
        }
        if (!document.body.classList.contains('nav-open')) return;
        if (e.key === 'Escape') setNav(false);
        if (e.key === 'Tab') {
            const focusables = [...sidebar.querySelectorAll('a[href], button:not([disabled])')].filter(el => el.getClientRects().length);
            const first = focusables[0], last = focusables[focusables.length - 1];
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
    });
    const desktop = matchMedia('(min-width: 761px)');
    desktop.addEventListener('change', e => { if (e.matches) { document.body.classList.remove('nav-open'); toggle.setAttribute('aria-expanded', 'false'); } });
    window.Teacher = { $, esc, fmtDate, fmtDateTime, badge, labels, today, addDays, monday, message, request, load, empty, bookingCard, bookingDetail, materialCard };
})();
