// Trang Tạo tài khoản (/admin/accounts-new): tạo từng tài khoản học sinh / giáo viên.
(function () {
    'use strict';

    const { API, api, fileToDataUrl, fmtSize, loadMeta, suggestUsername, ROLE_TEXT } = window.AccountsUI;

    const form = document.getElementById('acc-form');
    const $ = (id) => document.getElementById(id);
    const f = {
        role: $('f-role'), name: $('f-name'), cls: $('f-class'), username: $('f-username'),
        email: $('f-email'), phone: $('f-phone'), password: $('f-password'), photo: $('f-photo')
    };
    const submitBtn = $('btn-submit');
    const banner = $('form-banner');
    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const PHONE_RE = /^[0-9+\s().-]{8,20}$/;
    const USER_RE = /^[a-z0-9._-]{3,50}$/;

    let usernameTouched = false;   // người dùng đã tự sửa tên đăng nhập → ngừng tự gợi ý

    /* ---------- Lỗi từng ô ---------- */
    const errorEl = (name) => form.querySelector(`[data-error-for="${name}"]`);
    const inputOf = (name) => ({ role: f.role, full_name: f.name, class_name: f.cls, username: f.username,
        email: f.email, phone: f.phone, password: f.password, id_photo: $('photo-zone') }[name]);

    function setError(name, message) {
        const e = errorEl(name);
        const input = inputOf(name);
        if (e) { e.textContent = message || ''; e.hidden = !message; }
        if (input) {
            if (message) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid');
        }
    }
    const clearErrors = () => {
        form.querySelectorAll('[data-error-for]').forEach((e) => setError(e.dataset.errorFor, ''));
        banner.hidden = true;
    };
    Object.entries({ role: f.role, full_name: f.name, class_name: f.cls, username: f.username, email: f.email, phone: f.phone, password: f.password })
        .forEach(([name, el]) => el.addEventListener('input', () => setError(name, '')));

    /* ---------- Vai trò → lớp ---------- */
    function syncRole() {
        const teacher = f.role.value === 'teacher';
        f.cls.disabled = teacher;
        $('wrap-class').dataset.disabled = String(teacher);
        $('lbl-class').textContent = teacher ? 'Lớp' : 'Lớp *';
        if (teacher) { f.cls.value = ''; setError('class_name', ''); }
        suggest();
    }
    f.role.addEventListener('change', syncRole);

    /* ---------- Gợi ý tên đăng nhập ---------- */
    function suggest() {
        if (usernameTouched) return;
        f.username.value = suggestUsername({ role: f.role.value, full_name: f.name.value, class_name: f.cls.value });
    }
    f.name.addEventListener('input', suggest);
    f.cls.addEventListener('change', suggest);
    f.username.addEventListener('input', () => { usernameTouched = f.username.value.trim() !== ''; });

    /* ---------- Hình thức cấp mật khẩu ---------- */
    const NOTES = {
        generate: 'Mật khẩu được hiển thị sau khi tạo thành công. Chỉ cung cấp trực tiếp cho đúng người dùng.',
        manual: 'Nhập mật khẩu tạm từ 8 đến 72 ký tự. Chỉ cung cấp trực tiếp cho đúng người dùng.',
        email: 'Thông tin đăng nhập được gửi tới email nhận thông tin, nên cần nhập email hợp lệ.'
    };
    const mode = () => form.querySelector('input[name="password_mode"]:checked').value;
    function syncMode() {
        const m = mode();
        $('wrap-password').hidden = m !== 'manual';
        $('pw-note').textContent = NOTES[m];
        if (m !== 'manual') setError('password', '');
    }
    form.querySelectorAll('input[name="password_mode"]').forEach((r) => r.addEventListener('change', syncMode));

    /* ---------- Ảnh thẻ ---------- */
    const zone = $('photo-zone');
    const zTitle = zone.querySelector('.dz-title');
    const zSub = zone.querySelector('.dz-sub');
    const Z_TITLE = zTitle.textContent;
    const Z_SUB = zSub.textContent;
    const PHOTO_TYPES = ['image/jpeg', 'image/png'];
    const PHOTO_MAX = 5 * 1024 * 1024;
    const PHOTO_ERR = 'Ảnh thẻ phải là JPG hoặc PNG, tối đa 5 MB.';

    function showPhoto() {
        const file = f.photo.files && f.photo.files[0];
        zTitle.textContent = file ? file.name : Z_TITLE;
        zSub.textContent = file ? `${fmtSize(file.size)} · Bấm để đổi tệp` : Z_SUB;
    }
    zone.addEventListener('click', () => f.photo.click());
    zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); f.photo.click(); } });
    f.photo.addEventListener('click', (e) => e.stopPropagation());
    f.photo.addEventListener('change', () => {
        const file = f.photo.files && f.photo.files[0];
        showPhoto();
        setError('id_photo', file && (!PHOTO_TYPES.includes(file.type) || file.size > PHOTO_MAX) ? PHOTO_ERR : '');
    });
    ['dragenter', 'dragover'].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.remove('drag'); }));
    zone.addEventListener('drop', (e) => {
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
            f.photo.files = e.dataTransfer.files;
            f.photo.dispatchEvent(new Event('change', { bubbles: true }));
        }
    });

    /* ---------- Kiểm tra dữ liệu ---------- */
    function validate() {
        const v = {
            role: f.role.value,
            full_name: f.name.value.trim(),
            class_name: f.cls.value,
            username: f.username.value.trim(),
            email: f.email.value.trim(),
            phone: f.phone.value.trim(),
            password: f.password.value
        };
        const errs = {};
        if (!ROLE_TEXT[v.role]) errs.role = 'Vui lòng chọn vai trò.';
        if (!v.full_name) errs.full_name = 'Vui lòng nhập họ và tên.';
        if (v.role === 'student' && !v.class_name) errs.class_name = 'Vui lòng chọn lớp.';
        if (!v.username) errs.username = 'Vui lòng nhập tên đăng nhập.';
        else if (!USER_RE.test(v.username)) errs.username = 'Tên đăng nhập gồm 3–50 ký tự: chữ thường không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang.';
        if (v.email && !EMAIL_RE.test(v.email)) errs.email = 'Email không hợp lệ.';
        if (v.phone && !PHONE_RE.test(v.phone)) errs.phone = 'Số điện thoại không hợp lệ.';
        if (mode() === 'email' && !v.email) errs.email = errs.email || 'Cần nhập email để gửi thông tin đăng nhập.';
        if (mode() === 'manual' && (v.password.length < 8 || v.password.length > 72)) errs.password = 'Mật khẩu phải từ 8 đến 72 ký tự.';
        const file = f.photo.files && f.photo.files[0];
        if (file && (!PHOTO_TYPES.includes(file.type) || file.size > PHOTO_MAX)) errs.id_photo = PHOTO_ERR;
        return { v, errs, file };
    }

    /* ---------- Gửi ---------- */
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        clearErrors();
        const { v, errs, file } = validate();
        const names = Object.keys(errs);
        if (names.length) {
            names.forEach((n) => setError(n, errs[n]));
            const first = inputOf(names[0]);
            if (first) first.focus();
            return;
        }

        const body = {
            role: v.role,
            full_name: v.full_name,
            username: v.username,
            email: v.email,
            phone: v.phone,
            password_mode: mode(),
            must_change_password: form.elements.must_change_password.checked
        };
        if (v.role === 'student') body.class_name = v.class_name;
        if (mode() === 'manual') body.password = v.password;

        submitBtn.disabled = true;
        submitBtn.textContent = 'Đang tạo…';
        try {
            if (file) body.id_photo = await fileToDataUrl(file);
            const r = await api(API, { method: 'POST', body });
            const created = r.data || {};
            const roleText = v.role === 'student' ? `Học sinh · ${v.class_name}` : ROLE_TEXT.teacher;
            const audience = v.role === 'student' ? 'học sinh' : 'giáo viên';

            if (created.password) {
                Dialogs.accountCreated({
                    fullName: v.full_name, roleText, username: created.username || v.username,
                    password: created.password, audience
                });
            } else {
                Dialog.open({
                    title: 'Đã tạo tài khoản',
                    subtitle: `${v.full_name} · ${roleText}`,
                    size: 'md',
                    text: mode() === 'email'
                        ? `Thông tin đăng nhập đã được gửi tới ${v.email}.`
                        : `Tài khoản ${created.username || v.username} đã sẵn sàng.`,
                    submit: { label: 'Về danh sách tài khoản', href: '/admin/accounts' }
                });
            }
            form.reset();
            usernameTouched = false;
            showPhoto();
            syncRole();
            syncMode();
        } catch (err) {
            // Trùng tên đăng nhập / email → gắn lỗi vào đúng ô
            if (err.status === 409 && err.code === 'USERNAME_TAKEN') { setError('username', err.message); f.username.focus(); }
            else if (err.status === 409 && err.code === 'EMAIL_TAKEN') { setError('email', err.message); f.email.focus(); }
            else { banner.textContent = err.message; banner.hidden = false; }
        } finally {
            submitBtn.disabled = false;
            submitBtn.textContent = 'Tạo tài khoản';
        }
    });

    /* ---------- Khởi tạo ---------- */
    loadMeta().then(({ classes }) => {
        f.cls.insertAdjacentHTML('beforeend', classes.map((c) => `<option value="${window.AccountsUI.esc(c)}">${window.AccountsUI.esc(c)}</option>`).join(''));
    });
    syncRole();
    syncMode();
})();
