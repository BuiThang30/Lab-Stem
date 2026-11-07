/* ===== notification.js — thông báo hệ thống, dùng chung mọi role =====
 * - Lấy từ DB qua /api/notifications, tự cập nhật mỗi 15 giây
 * - Có thông báo MỚI -> hiện popup (toast) góc phải + tăng số trên chuông
 * - Chưa đọc: nền tím nhạt + chấm tím + tiêu đề đậm; Đã đọc: nền thường, chữ nhạt
 * - Bấm 1 thông báo -> đánh dấu đã đọc (+ chuyển tới trang liên quan nếu có link)
 * Cần #bell-button và #unread-badge (app-shell.js đã dựng sẵn). */
(function () {
    'use strict';

    const POLL_MS = 15000;

    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));

    // created_at của SQLite là UTC "YYYY-MM-DD HH:MM:SS"
    const timeAgo = (str) => {
        const t = new Date(String(str).replace(' ', 'T') + 'Z');
        if (isNaN(t)) return '';
        const sec = Math.floor((Date.now() - t.getTime()) / 1000);
        if (sec < 60) return 'Vừa xong';
        const min = Math.floor(sec / 60);
        if (min < 60) return `${min} phút trước`;
        const hr = Math.floor(min / 60);
        if (hr < 24) return `${hr} giờ trước`;
        const day = Math.floor(hr / 24);
        if (day === 1) return 'Hôm qua';
        if (day < 7) return `${day} ngày trước`;
        return t.toLocaleDateString('vi-VN');
    };

    const ICON_CHECK = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="m8 12.5 3 3 5-6"></path></svg>`;
    const ICON_BELL = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z"></path><path d="M10 20a2 2 0 0 0 4 0"></path></svg>`;
    const ICON_CLOSE = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"></circle><path d="m9 9 6 6M15 9l-6 6"></path></svg>`;

    function init() {
        const bellBtn = document.getElementById('bell-button');
        if (!bellBtn || document.getElementById('sys-notification-panel')) return;

        document.body.insertAdjacentHTML('beforeend', `
            <div id="sys-notification-panel" class="notification-panel" role="dialog" aria-label="Thông báo">
                <div class="noti-header">
                    <span class="noti-title">Thông báo</span>
                    <button type="button" class="icon-btn" id="noti-close-btn" aria-label="Đóng">${ICON_CLOSE}</button>
                </div>
                <div class="noti-tabs">
                    <div class="noti-tab active" data-filter="all">Tất cả</div>
                    <div class="noti-tab" data-filter="unread">Chưa đọc <span class="noti-tab-count" id="noti-tab-count"></span></div>
                </div>
                <div class="noti-actions">
                    <button type="button" class="btn-secondary" id="noti-mark-read">Đánh dấu tất cả đã đọc</button>
                </div>
                <p class="form-error" id="noti-error" role="alert" hidden></p>
                <div class="noti-list" id="noti-list-container"></div>
            </div>
            <div class="toast-stack" id="toast-stack" aria-live="polite"></div>
        `);

        const panel = document.getElementById('sys-notification-panel');
        const closeBtn = document.getElementById('noti-close-btn');
        const markReadBtn = document.getElementById('noti-mark-read');
        const listContainer = document.getElementById('noti-list-container');
        const toastStack = document.getElementById('toast-stack');
        const tabCount = document.getElementById('noti-tab-count');
        const tabs = panel.querySelectorAll('.noti-tab');
        const errorBox = document.getElementById('noti-error');

        let all = [];
        let unreadCount = 0;
        let currentFilter = 'all';
        let knownIds = null; // null = lần tải đầu, không bật popup

        /* ---------- Badge + đếm ---------- */
        const updateBadge = () => {
            const badge = document.getElementById('unread-badge');
            if (badge) {
                badge.textContent = unreadCount > 9 ? '9+' : unreadCount;
                badge.style.display = unreadCount > 0 ? 'flex' : 'none';
            }
            tabCount.textContent = unreadCount > 0 ? `(${unreadCount})` : '';
            markReadBtn.disabled = unreadCount === 0;
        };

        /* ---------- Danh sách ---------- */
        const renderList = () => {
            const filtered = currentFilter === 'unread' ? all.filter(n => !n.is_read) : all;

            if (filtered.length === 0) {
                listContainer.innerHTML = `<div class="noti-empty">${
                    currentFilter === 'unread' ? 'Bạn đã đọc hết thông báo.' : 'Chưa có thông báo nào.'
                }</div>`;
                return;
            }

            listContainer.innerHTML = filtered.map(n => {
                const unread = !n.is_read;
                const status = unread ? '<span class="read-status">Chưa đọc</span>' : '<span class="read-done">Đã đọc</span>';
                return `
                    <div class="noti-item${unread ? ' unread' : ' read'}" data-id="${n.id}" tabindex="0" role="button">
                        <div class="noti-icon">${ICON_CHECK}</div>
                        <div class="noti-content">
                            <h4>${esc(n.title)}</h4>
                            <p>${esc(n.content)}</p>
                            <div class="noti-meta">${status} · ${esc(n.category)} · ${esc(timeAgo(n.created_at))}</div>
                        </div>
                    </div>`;
            }).join('');
        };

        /* ---------- Popup thông báo mới ---------- */
        const showToast = (n) => {
            const el = document.createElement('div');
            el.className = 'toast';
            el.innerHTML = `
                <div class="toast-icon">${ICON_BELL}</div>
                <div class="toast-body">
                    <div class="toast-title">${esc(n.title)}</div>
                    <div class="toast-text">${esc(n.content)}</div>
                </div>`;
            const remove = () => { el.classList.add('out'); setTimeout(() => el.remove(), 200); };
            el.addEventListener('click', () => { remove(); openPanel(); });
            toastStack.appendChild(el);
            setTimeout(remove, 6000);
        };

        /* ---------- Tải từ DB ---------- */
        const fetchNotifications = async () => {
            try {
                const res = await fetch('/api/notifications');
                if (!res.ok) return;
                const data = await res.json();
                if (!data.success) return;

                if (knownIds) {
                    data.data
                        .filter(n => !n.is_read && !knownIds.has(n.id))
                        .reverse()               // cũ -> mới
                        .slice(-3)               // tối đa 3 popup mỗi lần
                        .forEach(showToast);
                }
                knownIds = new Set(data.data.map(n => n.id));

                all = data.data;
                unreadCount = data.unreadCount;
                updateBadge();
                renderList();
            } catch (error) {
                console.error(error);
            }
        };

        /* ---------- Đánh dấu đã đọc ---------- */
        const markOneRead = async (id) => {
            const n = all.find(x => x.id === id);
            if (!n) return false;
            if (n.is_read) return true;
            errorBox.hidden = true;
            try {
                const res = await fetch(`/api/notifications/${id}/read`, { method: 'PUT' });
                if (!res.ok) throw new Error('Không thể đánh dấu đã đọc. Vui lòng thử lại.');
                await fetchNotifications();
                return true;
            } catch (e) {
                errorBox.textContent = 'Không thể đánh dấu đã đọc. Vui lòng thử lại.';
                errorBox.hidden = false;
                return false;
            }
        };

        const markAllRead = async () => {
            markReadBtn.disabled = true;
            errorBox.hidden = true;
            try {
                const res = await fetch('/api/notifications/mark-all-read', { method: 'PUT' });
                if (!res.ok) throw new Error('Không thể đánh dấu đã đọc. Vui lòng thử lại.');
                await fetchNotifications();
            } catch (e) {
                errorBox.textContent = 'Không thể đánh dấu đã đọc. Vui lòng thử lại.';
                errorBox.hidden = false;
            } finally { updateBadge(); }
        };

        const openItem = async (itemEl) => {
            const id = Number(itemEl.dataset.id);
            const n = all.find(x => x.id === id);
            const read = await markOneRead(id);
            if (read && n && n.link) window.location.href = n.link;
        };

        /* ---------- Sự kiện ---------- */
        const openPanel = () => { panel.classList.add('active'); fetchNotifications(); };

        bellBtn.addEventListener('click', () => {
            if (panel.classList.contains('active')) panel.classList.remove('active');
            else openPanel();
        });
        closeBtn.addEventListener('click', () => panel.classList.remove('active'));

        document.addEventListener('click', (e) => {
            if (!panel.contains(e.target) && !bellBtn.contains(e.target) && !toastStack.contains(e.target)) {
                panel.classList.remove('active');
            }
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape') panel.classList.remove('active');
        });

        tabs.forEach(tab => tab.addEventListener('click', () => {
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            currentFilter = tab.dataset.filter;
            renderList();
        }));

        listContainer.addEventListener('click', (e) => {
            const item = e.target.closest('.noti-item');
            if (item) openItem(item);
        });
        listContainer.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            const item = e.target.closest('.noti-item');
            if (item) { e.preventDefault(); openItem(item); }
        });

        markReadBtn.addEventListener('click', markAllRead);

        fetchNotifications();
        setInterval(fetchNotifications, POLL_MS);
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden) fetchNotifications();
        });
    }

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
})();
