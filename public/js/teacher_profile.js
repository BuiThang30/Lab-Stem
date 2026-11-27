(function () {
    'use strict';
    const T = window.Teacher, { $ } = T;
    async function load() {
        const [profile, summary, prefs, materials] = await Promise.all([T.request('/api/profile'), T.request('/api/teacher/dashboard'), T.request('/api/profile/notifications'), T.request('/api/materials?filter=mine')]);
        const u = profile.data;
        $('profile-role').textContent = u.role_label;
        $('profile-name').textContent = $('pf-name').value = u.full_name;
        const avatar = $('profile-avatar');
        avatar.textContent = u.full_name.trim().charAt(0);
        if (u.id_photo) { // ảnh thẻ do nhà trường quản lý; lỗi tải thì giữ chữ cái đầu
            const img = new Image(); img.alt = '';
            img.onload = () => avatar.replaceChildren(img);
            img.src = u.id_photo;
        }
        $('profile-username').textContent = 'Tài khoản: ' + u.username;
        $('pf-role').value = u.role_label; $('pf-email').value = u.email || ''; $('pf-phone').value = u.phone || '';
        const start = T.monday(summary.today), end = T.addDays(start, 6);
        $('profile-lessons').textContent = summary.bookings.filter(b => b.usage_date >= start && b.usage_date <= end && b.is_class_schedule && b.status !== 'pending').length;
        $('profile-materials').textContent = materials.total;
        $('profile-reviews').textContent = summary.reviews.length;
        for (const key of ['requests', 'schedule', 'reminders', 'email']) $('pref-' + key).checked = Boolean(prefs.data[key]);
        $('pf-save').disabled = false; $('pref-save').disabled = false;
    }
    async function submit(form, errorId, buttonId, action) {
        const error = $(errorId), button = $(buttonId); error.hidden = true; button.disabled = true;
        try { await action(); } catch (e) { error.textContent = e.message; error.hidden = false; error.focus(); } finally { button.disabled = false; }
    }
    $('profile-form').addEventListener('submit', e => {
        e.preventDefault(); submit(e.target, 'pf-error', 'pf-save', async () => {
            await T.request('/api/profile', 'PUT', { full_name: $('pf-name').value, email: $('pf-email').value, phone: $('pf-phone').value });
            T.message('Đã lưu thông tin liên hệ.');
        });
    });
    $('password-form').addEventListener('submit', e => {
        e.preventDefault(); submit(e.target, 'pw-error', 'pw-save', async () => {
            await T.request('/api/profile/password', 'PUT', { current_password: $('pw-current').value, new_password: $('pw-new').value, confirm_password: $('pw-confirm').value });
            e.target.reset(); T.message('Đã cập nhật mật khẩu.');
        });
    });
    $('preferences-form').addEventListener('submit', e => {
        e.preventDefault(); submit(e.target, 'pref-error', 'pref-save', async () => {
            await T.request('/api/profile/notifications', 'PUT', Object.fromEntries(['requests', 'schedule', 'reminders', 'email'].map(key => [key, $('pref-' + key).checked])));
            T.message('Đã lưu tùy chọn thông báo.');
        });
    });
    $('profile-logout').addEventListener('click', () => window.AppShell.openLogout());
    T.load(load);
})();
