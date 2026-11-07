(function () {
    'use strict';

    const $ = (id) => document.getElementById(id);

    const CLOSE_ICON = `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/></svg>`;
    document.querySelectorAll('[data-close-icon]').forEach(b => { b.innerHTML = CLOSE_ICON; });

    /* ---------- Modal của trang ---------- */
    const pwdModal = $('pwd-overlay');
    const savedModal = $('saved-overlay');
    let lastFocus = null;

    const openModal = (m, focusEl) => {
        lastFocus = document.activeElement;
        m.hidden = false;
        (focusEl || m.querySelector('button')).focus();
    };
    const closeModal = (m) => {
        m.hidden = true;
        if (lastFocus && document.body.contains(lastFocus)) lastFocus.focus();
    };

    document.querySelectorAll('[data-page-modal] [data-close]').forEach(b =>
        b.addEventListener('click', () => closeModal(b.closest('[data-page-modal]'))));
    document.querySelectorAll('[data-page-modal]').forEach(m =>
        m.addEventListener('click', (e) => { if (e.target === m) closeModal(m); }));
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        document.querySelectorAll('[data-page-modal]').forEach(m => { if (!m.hidden) closeModal(m); });
    });

    const showError = (el, msg) => { el.textContent = msg; el.hidden = false; };
    const hideError = (el) => { el.hidden = true; };

    const call = async (url, method, body) => {
        const res = await fetch(url, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body)
        });
        let data = {};
        try { data = await res.json(); } catch (e) { /* bỏ qua */ }
        return { ok: res.ok, data };
    };

    /* ---------- Tải hồ sơ ---------- */
    let profile = null;

    async function loadProfile() {
        try {
            const res = await fetch('/api/profile');
            if (res.status === 401) { window.location.href = '/login'; return; }
            const d = await res.json();
            if (!d.success) throw new Error();
            profile = d.data;
            $('pf-name').value = profile.full_name || '';
            $('pf-role').value = profile.role_label || '';
            $('pf-username').value = profile.username || '';
            $('pf-email').value = profile.email || '';
            $('pf-phone').value = profile.phone || '';
            $('pwd-sub').textContent = `${profile.full_name} · ${profile.username}`;
        } catch (e) {
            showError($('pf-error'), 'Không tải được hồ sơ. Vui lòng tải lại trang.');
        }
    }

    /* ---------- Lưu thông tin ---------- */
    $('profile-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const err = $('pf-error');
        hideError(err);

        const body = {
            full_name: $('pf-name').value,
            email: $('pf-email').value,
            phone: $('pf-phone').value
        };
        if (!body.full_name.trim()) return showError(err, 'Họ và tên không được để trống.');

        const btn = $('pf-save');
        btn.disabled = true;
        try {
            const { ok, data } = await call('/api/profile', 'PUT', body);
            if (!ok) return showError(err, data.message || 'Không thể lưu thông tin.');

            profile.full_name = data.data.full_name;
            $('pf-name').value = data.data.full_name;
            $('pwd-sub').textContent = `${profile.full_name} · ${profile.username}`;
            document.dispatchEvent(new CustomEvent('profile:updated', { detail: { full_name: data.data.full_name } }));
            openModal(savedModal);
        } catch (e2) {
            showError(err, 'Lỗi kết nối server.');
        } finally {
            btn.disabled = false;
        }
    });

    /* ---------- Đổi mật khẩu ---------- */
    $('open-pwd').addEventListener('click', () => {
        $('pwd-form').reset();
        hideError($('pw-error'));
        openModal(pwdModal, $('pw-current'));
    });

    $('pwd-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const err = $('pw-error');
        hideError(err);

        const body = {
            current_password: $('pw-current').value,
            new_password: $('pw-new').value,
            confirm_password: $('pw-confirm').value
        };
        if (!body.current_password || !body.new_password || !body.confirm_password) {
            return showError(err, 'Vui lòng nhập đầy đủ thông tin.');
        }
        if (body.new_password.length < 8) return showError(err, 'Mật khẩu mới phải có ít nhất 8 ký tự.');
        if (body.new_password !== body.confirm_password) return showError(err, 'Mật khẩu nhập lại không khớp.');

        const btn = $('pw-save');
        btn.disabled = true;
        try {
            const { ok, data } = await call('/api/profile/password', 'PUT', body);
            if (!ok) return showError(err, data.message || 'Không thể đổi mật khẩu.');

            $('pwd-form').reset();
            pwdModal.hidden = true;
            openModal(savedModal);
        } catch (e2) {
            showError(err, 'Lỗi kết nối server.');
        } finally {
            btn.disabled = false;
        }
    });

    /* ---------- Nút Đăng xuất (dùng lại modal của shell) ---------- */
    $('profile-logout').addEventListener('click', () => {
        if (window.AppShell) window.AppShell.openLogout();
    });

    loadProfile();
})();
