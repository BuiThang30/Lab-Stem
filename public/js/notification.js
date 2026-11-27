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

        /* ---------- Popup nội dung tin nhắn "Liên hệ quản lý phòng" (chỉ admin) ---------- */
        const fmtTime = (v) => { const d = new Date(String(v).replace(' ', 'T') + 'Z'); return isNaN(d) ? '' : d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }); };
        const showContact = async (id, preset) => {
            let ov = document.getElementById('contact-overlay');
            if (!ov) {
                document.body.insertAdjacentHTML('beforeend', `
                    <div class="modal-overlay" id="contact-overlay" hidden>
                        <div class="modal modal-md" role="dialog" aria-modal="true" aria-labelledby="contact-title">
                            <div class="modal-header">
                                <div class="modal-title-group">
                                    <div class="modal-title" id="contact-title">Giáo viên liên hệ</div>
                                    <div class="modal-sub" id="contact-sub"></div>
                                </div>
                                <button type="button" class="icon-btn" id="contact-x" aria-label="Đóng">${ICON_CLOSE}</button>
                            </div>
                            <div class="modal-body" id="contact-body"></div>
                            <div class="modal-actions" id="contact-actions"></div>
                        </div>
                    </div>`);
                ov = document.getElementById('contact-overlay');
                const close = () => { ov.hidden = true; };
                document.getElementById('contact-x').addEventListener('click', close);
                ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
                document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !ov.hidden) close(); });
            }
            const body = document.getElementById('contact-body'), actions = document.getElementById('contact-actions');
            document.getElementById('contact-sub').textContent = '';
            body.textContent = 'Đang tải…'; actions.innerHTML = ''; ov.hidden = false;
            try {
                let m;
                if (preset) m = preset;
                else {
                    const res = await fetch(`/api/admin/contact/${id}`);
                    const d = await res.json();
                    if (!res.ok || !d.success) throw new Error(d.message || 'Không tải được tin nhắn.');
                    m = d.data;
                }
                document.getElementById('contact-title').textContent = m.subject;
                document.getElementById('contact-sub').textContent = `${m.topic_label || ''} · ${fmtTime(m.created_at)}`;
                const row = (l, v) => v ? `<div style="display:flex;gap:12px;margin-bottom:6px"><span style="min-width:96px;color:var(--text-secondary,#475569)">${l}</span><strong>${esc(v)}</strong></div>` : '';
                const who = m.role === 'student' ? 'Học sinh' : 'Giáo viên';
                const canReply = Boolean(id) && !preset;
                body.innerHTML = (m.full_name ? row(who, m.full_name) + row('Điện thoại', m.phone) + row('Email', m.email) : '') +
                    `<div style="margin-top:12px;white-space:pre-wrap;word-break:break-word">${esc(m.message)}</div>` +
                    (m.reply ? `<div style="margin-top:16px;padding:12px 14px;border-left:3px solid #534cd9;background:#f2f2ff;border-radius:8px;white-space:pre-wrap;word-break:break-word"><div style="font-size:12px;color:#443dcc;font-weight:600;margin-bottom:4px">Đã trả lời lúc ${esc(fmtTime(m.replied_at))}</div>${esc(m.reply)}</div>` : '') +
                    (canReply ? `<label style="display:block;margin-top:16px;font-weight:500" for="contact-reply">${m.reply ? 'Trả lời thêm' : 'Trả lời'}</label>
                        <textarea id="contact-reply" rows="4" maxlength="2000" placeholder="Nhập nội dung trả lời…" style="width:100%;margin-top:6px;padding:10px 12px;border:1px solid #c5cad1;border-radius:8px;font:inherit;resize:vertical"></textarea>
                        <div style="margin-top:6px;font-size:12px;color:#667085">${m.email ? `Bản trả lời được lưu trong mục Liên hệ của người gửi, gửi thông báo và email tới ${esc(m.email)}.` : 'Người này chưa có email nên chỉ gửi thông báo và lưu vào mục Liên hệ trong hệ thống.'}</div>
                        <div id="contact-reply-msg" role="status" style="margin-top:8px;font-size:14px" hidden></div>` : '');
                actions.innerHTML = (canReply ? '<button type="button" class="btn-primary" id="contact-send">Gửi trả lời</button>' : '') +
                    `<button type="button" class="${canReply ? 'btn-secondary' : 'btn-primary'}" id="contact-close">Đóng</button>`;
                document.getElementById('contact-close').addEventListener('click', () => { ov.hidden = true; });
                if (canReply) {
                    const send = document.getElementById('contact-send'), box = document.getElementById('contact-reply'), msg = document.getElementById('contact-reply-msg');
                    const say = (t, bad) => { msg.textContent = t; msg.style.color = bad ? '#b42318' : '#027a48'; msg.hidden = false; };
                    send.addEventListener('click', async () => {
                        const text = box.value.trim();
                        if (!text) { say('Hãy nhập nội dung trả lời.', true); return box.focus(); }
                        send.disabled = true; send.textContent = 'Đang gửi…';
                        try {
                            const res = await fetch(`/api/admin/contact/${id}/reply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: text }) });
                            const d = await res.json();
                            if (!res.ok || !d.success) throw new Error(d.message || 'Không gửi được. Vui lòng thử lại.');
                            const note = { sent: 'Đã gửi trả lời qua thông báo và email.', failed: 'Đã lưu và gửi thông báo, nhưng email chưa gửi được (kiểm tra địa chỉ email và cấu hình MAIL_USER/MAIL_PASS).',
                                disabled: 'Đã lưu và gửi thông báo. Email chưa được bật (chưa cấu hình MAIL_USER/MAIL_PASS).', 'no-email': 'Đã lưu và gửi thông báo (người này chưa có email).', 'opted-out': 'Đã lưu và gửi thông báo. Người này đã tắt nhận email nên không gửi mail.' }[d.emailed] || 'Đã gửi trả lời.';
                            say(note, d.emailed === 'failed'); box.value = ''; send.textContent = 'Đã gửi';
                        } catch (e) { say(e.message, true); send.disabled = false; send.textContent = 'Gửi trả lời'; }
                    });
                    box.focus();
                } else document.getElementById('contact-close').focus();
            } catch (e) {
                body.textContent = e.message || 'Không tải được tin nhắn.';
                actions.innerHTML = '<button type="button" class="btn-primary" id="contact-close">Đóng</button>';
                document.getElementById('contact-close').addEventListener('click', () => { ov.hidden = true; });
            }
        };
        // Thông báo "Liên hệ" cũ không còn tin gốc: vẫn hiện popup bằng nội dung đầy đủ trong thông báo
        const showNotice = (n) => {
            showContact(0, { subject: String(n.title).replace(/^Giáo viên liên hệ:\s*/, ''), message: n.content, topic_label: 'Liên hệ', created_at: n.created_at });
        };
        const contactIdOf = (n) => { const m = n && typeof n.link === 'string' ? /^contact:(\d+)$/.exec(n.link) : null; return m ? Number(m[1]) : null; };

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
            el.addEventListener('click', () => { remove(); const cid = contactIdOf(n); if (cid) { markOneRead(n.id); showContact(cid); } else if (n.category === 'Liên hệ') { markOneRead(n.id); showNotice(n); } else openPanel(); });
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
            const cid = contactIdOf(n);
            if (read && cid) { panel.classList.remove('active'); return showContact(cid); }
            if (read && n && n.category === 'Liên hệ') { panel.classList.remove('active'); return showNotice(n); }
            if (read && n && n.link && !/^contact:/.test(n.link)) window.location.href = n.link;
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
