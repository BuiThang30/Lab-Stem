/* ===== app-shell.js — COMPONENT DÙNG CHUNG CHO MỌI TRANG =====
 *
 * Cách dùng trong 1 trang (chỉ cần 1 thẻ bọc + 1 script):
 *
 *   <body>
 *     <div id="app-shell" data-role="admin" data-active="dashboard" data-title="Tổng quan vận hành">
 *        ...nội dung riêng của trang...
 *     </div>
 *     <script src="/js/components/app-shell.js"></script>
 *     <script src="/js/trang_cua_ban.js"></script>
 *   </body>
 *
 * Shell sẽ tự dựng: sidebar (menu theo role) · topbar (breadcrumb + chuông thông báo)
 * · menu tài khoản (click avatar → "Đăng xuất") · modal xác nhận đăng xuất · footer,
 * kiểm tra đăng nhập/role, và nạp /js/notification.js.
 *
 * Thêm trang mới   → thêm 1 dòng vào NAV[role].items bên dưới.
 * Thêm role mới    → thêm 1 khối NAV.teacher / NAV.student bên dưới.
 */
(function () {
    'use strict';
    // Trang tin tức bên ngoài: mục "Tin tức" ở thanh bên mở trang này trong tab mới
    const NEWS_URL = 'https://newsstem.pcv.io.vn';

    const root = document.getElementById('app-shell');
    if (!root) return;

    /* ---------- Icon (stroke, 24x24) ---------- */
    const svg = (inner, size = 20) =>
        `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

    const ICONS = {
        home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
        check: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 3 3 5-6"/>',
        box: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/>',
        calendar: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18"/>',
        sliders: '<path d="M4 6h8M18 6h2M4 12h2M12 12h8M4 18h10M20 18h0"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>',
        info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
        chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/><path d="M8.5 10h7M8.5 13.5h4"/>',
        report: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',
        bell: '<path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9z"/><path d="M10 20a2 2 0 0 0 4 0"/>',
        xcircle: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
        user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
        logout: '<path d="M9 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4"/><path d="m16 8 4 4-4 4M20 12H9"/>'
    };

    /* ---------- Cấu hình menu theo role ---------- */
    const NAV = {
        admin: {
            groupLabel: 'QUẢN TRỊ VIÊN',
            roleText: 'Quản trị viên',
            profileHref: '/admin/profile',
            space: 'Không gian quản trị viên',
            items: [
                { key: 'dashboard',  href: '/admin/dashboard',  label: 'Tổng quan',          icon: 'home' },
                { key: 'requests',   href: '/admin/requests',   label: 'Yêu cầu',            icon: 'check' },
                { key: 'handoffs',   href: '/admin/handoffs',   label: 'Bàn giao & nhận trả', icon: 'box' },
                { key: 'schedule',   href: '/admin/schedule',   label: 'Lịch phòng',         icon: 'calendar' },
                { key: 'rooms',      href: '/admin/rooms',      label: 'Quản lý phòng',      icon: 'home' },
                { key: 'inventory',  href: '/admin/inventory',  label: 'Kho thiết bị',       icon: 'box' },
                { key: 'issues',     href: '/admin/issues',     label: 'Sự cố & bảo dưỡng',  icon: 'sliders' },
                { key: 'accounts',   href: '/admin/accounts',   label: 'Tài khoản',          icon: 'info' },
                { key: 'moderation', href: '/admin/moderation', label: 'Kiểm duyệt',         icon: 'chat' },
                { key: 'news',       href: NEWS_URL,           label: 'Tin tức',            icon: 'report', external: true },
                { key: 'forum-resources', href: '/admin/forum-resources', label: 'Tài liệu diễn đàn', icon: 'report' },
                { key: 'reports',    href: '/admin/reports',    label: 'Báo cáo',            icon: 'report' }
            ],
            tip: { title: 'Vận hành phòng lab', text: 'Duyệt yêu cầu và ghi nhận bàn giao theo thực tế.' }
        },
        teacher: {
            groupLabel: 'KHÔNG GIAN GIÁO VIÊN', roleText: 'Giáo viên',
            profileHref: '/teacher/profile', space: 'Không gian giáo viên',
            items: [
                { key: 'dashboard', href: '/teacher/dashboard', label: 'Tổng quan', icon: 'home' },
                { key: 'schedule', href: '/teacher/schedule', label: 'Lịch dạy & đặt phòng', icon: 'calendar' },
                { key: 'equipment', href: '/teacher/equipment', label: 'Thiết bị', icon: 'box' },
                { key: 'materials', href: '/teacher/materials', label: 'Tài liệu', icon: 'report' },
                { key: 'reviews', href: '/teacher/reviews', label: 'Nhận xét buổi học', icon: 'check' },
                { key: 'news', href: NEWS_URL, label: 'Tin tức', icon: 'report', external: true },
                { key: 'forum', href: '/teacher/forum', label: 'Diễn đàn', icon: 'chat' },
                { key: 'contact', href: '/teacher/contact', label: 'Liên hệ quản lý phòng', icon: 'user' }
            ],
            tip: { title: 'Cần hỗ trợ?', text: 'Liên hệ giáo viên quản lý phòng STEM.', href: '/teacher/contact' }
        },
        student: {
            groupLabel: 'HỌC SINH', roleText: 'Học sinh',
            profileHref: '/student/profile', space: 'Không gian học sinh',
            items: [
                { key: 'dashboard', href: '/student/dashboard', label: 'Tổng quan', icon: 'home' },
                { key: 'equipment', href: '/student/equipment', label: 'Thiết bị', icon: 'box' },
                { key: 'borrows', href: '/student/borrows', label: 'Phiếu mượn', icon: 'report' },
                { key: 'schedule', href: '/student/schedule', label: 'Lịch học', icon: 'calendar' },
                { key: 'materials', href: '/student/materials', label: 'Tài liệu', icon: 'report' },
                { key: 'news', href: NEWS_URL, label: 'Tin tức', icon: 'report', external: true },
                { key: 'forum', href: '/student/forum', label: 'Diễn đàn', icon: 'chat' },
                { key: 'contact', href: '/student/contact', label: 'Liên hệ quản lý phòng', icon: 'user' }
            ],
            tip: { title: 'Cần hỗ trợ?', text: 'Liên hệ giáo viên quản lý khi cần hỗ trợ mượn trả.', href: '/student/contact' }
        }
    };

    const role = root.dataset.role || 'admin';
    const cfg = NAV[role];
    if (!cfg) {
        console.error('[app-shell] Chưa cấu hình menu cho role:', role);
        return;
    }
    const activeKey = root.dataset.active || '';
    const pageTitle = root.dataset.title || document.title;

    /* ---------- Dựng khung ---------- */
    const pageNodes = Array.from(root.childNodes); // nội dung riêng của trang
    root.classList.add('admin-layout');

    const navHTML = cfg.items.map(it => `
        <a class="nav-item${it.key === activeKey ? ' active' : ''}" href="${it.href}"${it.external ? ' target="_blank" rel="noopener noreferrer"' : ''}${it.key === activeKey ? ' aria-current="page"' : ''}>
            ${svg(ICONS[it.icon])}<span>${it.label.replace(/&/g, '&amp;')}</span>
        </a>`).join('');

    root.innerHTML = `
        <aside class="sidebar">
            <div class="brand">
                <div class="brand-name">STEM Lab</div>
                <div class="brand-sub">THPT Bắc Đông Quan</div>
            </div>

            <nav class="nav-group" aria-label="Điều hướng chính">
                <div class="nav-group-label">${cfg.groupLabel}</div>
                ${navHTML}
            </nav>

            <div class="sidebar-spacer"></div>

            <${cfg.tip.href ? `a href="${cfg.tip.href}"` : 'div'} class="sidebar-tip"${cfg.tip.href ? ' style="display:block;text-decoration:none;color:inherit"' : ''}>
                <div class="sidebar-tip-title">${cfg.tip.title}</div>
                <div class="sidebar-tip-text">${cfg.tip.text}</div>
            </${cfg.tip.href ? 'a' : 'div'}>

            <div class="profile-wrap">
                <div class="profile-menu" id="profile-menu" role="menu" hidden>
                    <button type="button" class="profile-menu-item" id="open-logout" role="menuitem">
                        ${svg(ICONS.logout, 18)}<span>Đăng xuất</span>
                    </button>
                    <a class="profile-menu-item neutral" href="${cfg.profileHref}" role="menuitem">
                        ${svg(ICONS.user, 18)}<span>Hồ sơ cá nhân</span>
                    </a>
                </div>
                <button type="button" class="user-profile" id="profile-btn" aria-haspopup="menu" aria-expanded="false" aria-controls="profile-menu">
                    <div class="avatar" id="shell-avatar">…</div>
                    <div class="user-identity">
                        <span class="user-name" id="shell-fullname">Đang tải...</span>
                        <span class="user-role">${cfg.roleText}</span>
                    </div>
                </button>
            </div>
        </aside>

        <main class="main-content">
            <header class="top-bar">
                <span class="crumb">${cfg.space}</span>
                <span class="crumb-sep">/</span>
                <span class="crumb-current" id="shell-crumb"></span>
                <div class="top-bar-spacer"></div>
                <button type="button" class="icon-btn" id="bell-button" aria-label="Thông báo">
                    ${svg(ICONS.bell, 22)}
                    <span class="bell-badge" id="unread-badge" style="display:none">0</span>
                </button>
            </header>
            <div class="page-content" id="shell-content">
                <footer class="footer">
                    <span>STEM Lab · THPT Bắc Đông Quan</span>
                    <span>${role === 'teacher' && activeKey === 'dashboard' ? 'Không gian làm việc dành cho giáo viên' : cfg.space}</span>
                </footer>
            </div>
        </main>
    `;

    root.querySelector('#shell-crumb').textContent = pageTitle;
    const content = root.querySelector('#shell-content');
    content.prepend(...pageNodes);

    /* ---------- Modal đăng xuất (gắn vào body) ---------- */
    document.body.insertAdjacentHTML('beforeend', `
        <div class="modal-overlay" id="logout-overlay" hidden>
            <div class="modal" role="dialog" aria-modal="true" aria-labelledby="logout-title">
                <div class="modal-header">
                    <div class="modal-title-group">
                        <div class="modal-title" id="logout-title">Đăng xuất khỏi STEM Lab?</div>
                        <div class="modal-sub">Bạn có thể đăng nhập lại bằng tài khoản được nhà trường cấp.</div>
                    </div>
                    <button type="button" class="icon-btn" id="logout-x" aria-label="Đóng">${svg(ICONS.xcircle, 22)}</button>
                </div>
                <div class="modal-body">Những nội dung chưa lưu sẽ không được giữ lại.</div>
                <div class="modal-error" id="logout-error" hidden>Không thể đăng xuất lúc này. Vui lòng thử lại.</div>
                <div class="modal-actions">
                    <button type="button" class="btn-secondary" id="logout-cancel">Đóng</button>
                    <button type="button" class="btn-danger" id="logout-confirm">Đăng xuất</button>
                </div>
            </div>
        </div>
    `);

    const profileBtn = document.getElementById('profile-btn');
    const profileMenu = document.getElementById('profile-menu');
    const overlay = document.getElementById('logout-overlay');
    const confirmBtn = document.getElementById('logout-confirm');
    const errorBox = document.getElementById('logout-error');

    const setMenu = (open) => {
        profileMenu.hidden = !open;
        profileBtn.setAttribute('aria-expanded', String(open));
    };

    const openModal = () => {
        setMenu(false);
        errorBox.hidden = true;
        overlay.hidden = false;
        document.getElementById('logout-cancel').focus();
    };

    const closeModal = () => {
        overlay.hidden = true;
        profileBtn.focus();
    };

    // Cho trang khác (vd: nút Đăng xuất ở trang Hồ sơ) mở modal đăng xuất
    window.AppShell = { openLogout: openModal };

    // Trang Hồ sơ lưu tên mới xong -> cập nhật sidebar ngay
    document.addEventListener('profile:updated', (e) => {
        const name = (e.detail && e.detail.full_name) || '';
        if (!name) return;
        document.getElementById('shell-fullname').textContent = name;
        document.getElementById('shell-avatar').textContent = name.trim().charAt(0).toUpperCase();
    });

    profileBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        setMenu(profileMenu.hidden);
    });
    document.getElementById('open-logout').addEventListener('click', openModal);
    document.getElementById('logout-cancel').addEventListener('click', closeModal);
    document.getElementById('logout-x').addEventListener('click', closeModal);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeModal(); });

    document.addEventListener('click', (e) => {
        if (!profileMenu.hidden && !profileMenu.contains(e.target)) setMenu(false);
    });
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        if (!overlay.hidden) closeModal();
        else setMenu(false);
    });

    confirmBtn.addEventListener('click', async () => {
        confirmBtn.disabled = true;
        errorBox.hidden = true;
        try {
            const res = await fetch('/api/auth/logout', { method: 'POST' });
            if (!res.ok) throw new Error('logout failed');
            window.location.href = '/login';
        } catch (err) {
            errorBox.hidden = false;
            confirmBtn.disabled = false;
        }
    });

    /* ---------- Bắt buộc đổi mật khẩu (tài khoản mới / admin vừa cấp lại) ---------- */
    function forcePasswordChange() {
        const css = document.createElement('style');
        css.textContent = `
        .fpc-ov{position:fixed;inset:0;z-index:99999;background:rgba(15,23,42,.65);display:flex;align-items:center;justify-content:center;padding:16px;overflow:auto}
        .fpc-box{background:#fff;color:#111827;border-radius:14px;max-width:420px;width:100%;padding:24px;box-shadow:0 20px 50px rgba(0,0,0,.3);font-family:inherit}
        .fpc-box h2{margin:0 0 6px;font-size:18px}.fpc-box p{margin:0 0 16px;font-size:14px;color:#4b5563;line-height:20px}
        .fpc-box label{display:block;font-size:13px;font-weight:600;margin:12px 0 4px}
        .fpc-box input{width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #d1d5db;border-radius:8px;font-size:14px}
        .fpc-err{color:#b42318;font-size:13px;margin-top:10px}
        .fpc-act{display:flex;gap:8px;margin-top:18px}.fpc-act button{flex:1;padding:10px;border-radius:8px;font-size:14px;font-weight:600;cursor:pointer;border:1px solid #d1d5db;background:#fff}
        .fpc-act .fpc-ok{background:#4f46e5;border-color:#4f46e5;color:#fff}.fpc-act button:disabled{opacity:.6;cursor:wait}`;
        document.head.appendChild(css);
        const ov = document.createElement('div');
        ov.className = 'fpc-ov';
        ov.innerHTML = `<form class="fpc-box" role="dialog" aria-modal="true" aria-labelledby="fpc-t">
            <h2 id="fpc-t">Đổi mật khẩu để tiếp tục</h2>
            <p>Mật khẩu của bạn do quản trị viên cấp. Vì an toàn, hãy đặt mật khẩu mới của riêng bạn trước khi sử dụng hệ thống.</p>
            <label for="fpc-cur">Mật khẩu hiện tại (mật khẩu được cấp)</label><input id="fpc-cur" type="password" autocomplete="current-password" required>
            <label for="fpc-new">Mật khẩu mới</label><input id="fpc-new" type="password" autocomplete="new-password" placeholder="Tối thiểu 8 ký tự" required>
            <label for="fpc-cf">Nhập lại mật khẩu mới</label><input id="fpc-cf" type="password" autocomplete="new-password" required>
            <div class="fpc-err" id="fpc-err" role="alert" hidden></div>
            <div class="fpc-act"><button type="button" id="fpc-out">Đăng xuất</button><button type="submit" class="fpc-ok" id="fpc-go">Đổi mật khẩu</button></div>
        </form>`;
        document.body.appendChild(ov);
        const $ = id => ov.querySelector('#' + id);
        const err = m => { $('fpc-err').textContent = m; $('fpc-err').hidden = !m; };
        $('fpc-cur').focus();
        $('fpc-out').addEventListener('click', () => fetch('/api/auth/logout', { method: 'POST' }).finally(() => { window.location.href = '/login'; }));
        ov.querySelector('form').addEventListener('submit', async e => {
            e.preventDefault(); err('');
            const body = { current_password: $('fpc-cur').value, new_password: $('fpc-new').value, confirm_password: $('fpc-cf').value };
            if (body.new_password.length < 8) return err('Mật khẩu mới phải có ít nhất 8 ký tự.');
            if (body.new_password !== body.confirm_password) return err('Mật khẩu nhập lại không khớp.');
            $('fpc-go').disabled = true;
            try {
                const r = await fetch('/api/profile/password', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
                const d = await r.json().catch(() => ({}));
                if (!r.ok || !d.success) { $('fpc-go').disabled = false; return err(d.message || 'Không đổi được mật khẩu.'); }
                window.location.reload();
            } catch (x) { $('fpc-go').disabled = false; err('Lỗi kết nối. Vui lòng thử lại.'); }
        });
    }

    /* ---------- Kiểm tra đăng nhập + điền tên ---------- */
    fetch('/api/auth/me')
        .then(r => r.json())
        .then(data => {
            if (!data.success || (data.user.role !== role && !(role === 'teacher' && data.user.role === 'admin'))) throw new Error('unauthorized');
            const name = data.user.full_name || data.user.username;
            document.getElementById('shell-fullname').textContent = name;
            document.getElementById('shell-avatar').textContent = name.trim().charAt(0).toUpperCase();
            if (role === 'teacher' && data.user.role === 'admin') root.querySelector('.user-role').textContent = 'Quản trị viên';
            if (data.user.role === 'admin') {
                const link = document.createElement('a');
                link.className = 'profile-menu-item neutral';
                link.href = role === 'admin' ? '/teacher/dashboard' : '/admin/dashboard';
                link.setAttribute('role', 'menuitem');
                link.textContent = role === 'admin' ? 'Không gian giáo viên' : 'Về trang quản trị';
                profileMenu.appendChild(link);
            }
            if (data.user.must_change_password) return forcePasswordChange();
            document.dispatchEvent(new CustomEvent('shell:ready', { detail: { user: data.user } }));
        })
        .catch(() => { window.location.href = '/login'; });

    /* ---------- Nạp panel thông báo (dùng chung) ---------- */
    const s = document.createElement('script');
    s.src = '/js/notification.js';
    document.body.appendChild(s);
})();
