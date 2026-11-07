/* ===== student_profile.js — Hồ sơ cá nhân học sinh (/api/profile) =====
 * Học sinh chỉ sửa được email và số điện thoại; họ tên, lớp, tên đăng nhập do nhà trường quản lý. */
(function () {
    'use strict';
    const T = window.Teacher, { $, esc } = T;

    // "Nguyễn An" → "NA"
    const initials = name => { const w = String(name).trim().split(/\s+/); return ((w[0] || '')[0] + (w.length > 1 ? w[w.length - 1][0] : '')).toUpperCase(); };

    async function load() {
        const u = (await T.request('/api/profile')).data;
        $('profile-name').textContent = $('pf-name').value = u.full_name;
        $('profile-meta').textContent = [u.class_name, u.code || u.username].filter(Boolean).join(' · ');
        $('pf-class').value = u.class_name || '';
        $('pf-username').value = u.username;
        $('pf-email').value = u.email || '';
        $('pf-phone').value = u.phone || '';
        const avatar = $('profile-avatar');
        avatar.textContent = initials(u.full_name);
        if (u.id_photo) { // ảnh thẻ do nhà trường quản lý; lỗi tải thì giữ chữ cái đầu
            const img = new Image(); img.alt = '';
            img.onload = () => avatar.replaceChildren(img);
            img.src = u.id_photo;
        }
        $('pf-save').disabled = false;
    }

    $('profile-form').addEventListener('submit', async e => {
        e.preventDefault();
        const error = $('pf-error'), button = $('pf-save');
        error.hidden = true; button.disabled = true;
        try {
            await T.request('/api/profile', 'PUT', { full_name: $('pf-name').value, email: $('pf-email').value, phone: $('pf-phone').value });
            Dialogs.saved({ title: 'Đã lưu thông tin' });
        } catch (err) {
            error.textContent = err.message; error.hidden = false; error.focus();
        } finally { button.disabled = false; }
    });

    $('open-pwd').addEventListener('click', () => Dialog.open({
        title: 'Đổi mật khẩu', subtitle: 'Mật khẩu mới có từ 8 đến 72 ký tự.', size: 'md',
        fields: [
            { type: 'password', name: 'current', label: 'Mật khẩu hiện tại', placeholder: 'Nhập mật khẩu hiện tại', required: true },
            { type: 'password', name: 'next', label: 'Mật khẩu mới', placeholder: 'Tối thiểu 8 ký tự', required: true },
            { type: 'password', name: 'confirm', label: 'Nhập lại mật khẩu mới', placeholder: 'Nhập lại mật khẩu mới', required: true }
        ],
        cancelLabel: 'Hủy', submit: { label: 'Lưu mật khẩu', variant: 'primary' },
        onSubmit: async v => {
            if (v.next.length < 8 || v.next.length > 72) throw new Error('Mật khẩu mới phải từ 8 đến 72 ký tự.');
            if (v.next !== v.confirm) throw new Error('Mật khẩu nhập lại không khớp.');
            await T.request('/api/profile/password', 'PUT', { current_password: v.current, new_password: v.next, confirm_password: v.confirm });
            T.message('Đã cập nhật mật khẩu.');
        }
    }));

    $('profile-logout').addEventListener('click', () => window.AppShell.openLogout());
    T.load(load);
})();
