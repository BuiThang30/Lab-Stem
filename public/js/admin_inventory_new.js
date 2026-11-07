/* ===== admin_inventory_new.js — trang "Thêm thiết bị vào kho" ===== */
(function () {
    'use strict';
    const { api } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);

    const MAX_IMAGE = 5 * 1024 * 1024;
    let imageData = null;   // data URL của ảnh đã chọn
    let busy = false;

    const setError = (msg, input) => {
        const box = $('f-error');
        box.textContent = msg || '';
        box.hidden = !msg;
        document.querySelectorAll('#inv-form [aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
        if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
    };

    /* ---------- Nạp lĩnh vực + ngày hôm nay ---------- */
    async function init() {
        const { ok, data } = await api('/api/inventory/meta');
        if (!ok || !data.success) { setError('Không tải được danh sách lĩnh vực. Vui lòng tải lại trang.'); return; }
        $('f-category').innerHTML = data.categories.map((c) => `<option value="${c.replace(/"/g, '&quot;')}">${c.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</option>`).join('');
        $('f-date').value = data.today;
        $('f-date').max = data.today;
    }

    /* ---------- Ảnh minh họa ---------- */
    const imgError = (msg) => { $('img-error').textContent = msg || ''; $('img-error').hidden = !msg; };

    function clearImage() {
        imageData = null;
        $('f-image').value = '';
        $('img-preview').hidden = true;
        $('img-zone-wrap').hidden = false;
        $('img-preview-box').style.backgroundImage = '';
        imgError('');
    }

    function pickImage(file) {
        imgError('');
        if (!file) return;
        if (!/^image\/(png|jpeg)$/.test(file.type)) { $('f-image').value = ''; return imgError('Ảnh phải là JPG hoặc PNG.'); }
        if (file.size > MAX_IMAGE) { $('f-image').value = ''; return imgError('Ảnh vượt quá 5 MB.'); }
        const reader = new FileReader();
        reader.onload = () => {
            imageData = reader.result;
            $('img-preview-box').style.backgroundImage = `url("${imageData}")`;
            $('img-name').textContent = file.name;
            $('img-preview').hidden = false;
            $('img-zone-wrap').hidden = true;
        };
        reader.onerror = () => imgError('Không đọc được tệp ảnh. Vui lòng chọn lại.');
        reader.readAsDataURL(file);
    }

    const dz = $('dz');
    dz.addEventListener('click', () => $('f-image').click());
    dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('f-image').click(); } });
    ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drag'); }));
    dz.addEventListener('drop', (e) => pickImage(e.dataTransfer && e.dataTransfer.files[0]));
    $('f-image').addEventListener('click', (e) => e.stopPropagation());
    $('f-image').addEventListener('change', (e) => pickImage(e.target.files[0]));
    $('img-remove').addEventListener('click', clearImage);

    /* ---------- Gửi ---------- */
    $('inv-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy) return;
        setError('');

        const v = {
            name: $('f-name').value.trim(),
            code: $('f-code').value.trim().toUpperCase(),
            category: $('f-category').value,
            description: $('f-description').value.trim(),
            specs: $('f-specs').value.trim(),
            location: $('f-location').value.trim(),
            received_date: $('f-date').value,
            source: $('f-source').value.trim()
        };
        const rawQty = $('f-quantity').value.trim();
        const qty = Number(rawQty);

        if (!v.name) return setError('Nhập tên thiết bị.', $('f-name'));
        if (!v.code) return setError('Nhập mã thiết bị.', $('f-code'));
        if (!/^[A-Z0-9][A-Z0-9._-]{1,39}$/.test(v.code)) return setError('Mã thiết bị chỉ gồm chữ, số, dấu gạch ngang, gạch dưới hoặc dấu chấm (2–40 ký tự).', $('f-code'));
        if (!v.category) return setError('Chọn lĩnh vực.', $('f-category'));
        if (rawQty === '' || !Number.isInteger(qty) || qty < 1 || qty > 9999) return setError('Số lượng nhập phải là số nguyên từ 1 đến 9999.', $('f-quantity'));
        if (!v.location) return setError('Nhập vị trí lưu trữ.', $('f-location'));
        if (!v.received_date) return setError('Chọn ngày nhập kho.', $('f-date'));
        if ($('f-date').max && v.received_date > $('f-date').max) return setError('Ngày nhập kho không được ở tương lai.', $('f-date'));

        busy = true;
        $('btn-save').disabled = true;
        try {
            const { ok, data } = await api('/api/inventory', 'POST', { ...v, quantity: qty, image: imageData || undefined });
            if (!ok || !data.success) {
                return setError(data.message || 'Không thể lưu thiết bị lúc này. Vui lòng thử lại.');
            }
            window.location.href = `/admin/inventory-detail?id=${data.id}&created=1`;
        } finally {
            busy = false;
            $('btn-save').disabled = false;
        }
    });

    init();
})();
