/* ===== admin_inventory_detail.js — chi tiết thiết bị trong kho ===== */
(function () {
    'use strict';
    const { esc, fmtDate, api, ICON_CHECK } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);

    const id = Number(new URLSearchParams(location.search).get('id'));
    let banner = new URLSearchParams(location.search).get('created') === '1' ? 'Đã thêm thiết bị vào kho.' : '';
    let current = null;

    const pad2 = (n) => String(n).padStart(2, '0');
    const dm = (d) => { const f = fmtDate(d); return f ? f.slice(0, 5) : ''; };
    const row = (label, value) => `<div class="info-row"><span class="info-label">${esc(label)}</span><span class="info-value">${esc(value)}</span></div>`;

    const ICON_BOX = '<svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4 7v10l8 4 8-4V7l-8-4Z"/><path d="m4 7 8 4 8-4M12 11v10"/></svg>';

    const badge = (d) => d.available > 0 ? '<span class="badge-success">Có thể mượn</span>'
        : d.stopped > 0 ? '<span class="badge-warning">Tạm ngừng cho mượn</span>'
        : '<span class="badge-error">Hết hàng</span>';

    // Chỉ dùng ảnh do chính máy chủ lưu
    const safeImage = (u) => /^\/uploads\/equipment\/[a-f0-9]+\.(png|jpg)$/.test(u || '') ? u : null;

    function render(d) {
        current = d;
        const title = d.name;
        $('d-title').textContent = title;
        $('d-sub').textContent = [d.code, d.category, d.location].filter(Boolean).join(' · ');
        document.title = `${title} - Quản trị viên`;
        const crumb = document.getElementById('shell-crumb');
        if (crumb) crumb.textContent = title;

        $('d-banner').innerHTML = banner ? `<div class="alert alert-success" role="status">${ICON_CHECK}<div class="alert-title">${esc(banner)}</div></div>` : '';
        $('s-total').textContent = pad2(d.total);
        $('s-available').textContent = pad2(d.available);
        $('s-borrowing').textContent = pad2(d.borrowing);
        $('s-stopped').textContent = pad2(d.stopped);

        const img = safeImage(d.image);
        $('d-card').innerHTML = `
            <div class="inv-eq-id">
                ${img ? `<div class="inv-eq-img" style="background-image:url('${img}')" role="img" aria-label="${esc(d.name)}"></div>`
                      : `<div class="inv-eq-img">${ICON_BOX}<span>Chưa có ảnh minh họa</span></div>`}
                ${badge(d)}
                <div class="inv-img-actions">
                    <button type="button" class="btn-secondary" id="btn-img">${img ? 'Đổi ảnh' : 'Tải ảnh lên'}</button>
                    ${img ? '<button type="button" class="btn-secondary inv-img-remove" id="btn-img-remove">Xóa ảnh</button>' : ''}
                </div>
                <p class="inv-img-msg" id="img-msg" role="status" hidden></p>
            </div>
            <p class="inv-eq-name">${esc(d.name)}</p>
            <p class="inv-eq-code">${esc([d.code, d.category].filter(Boolean).join(' · '))}</p>
            ${d.specs ? `<p class="inv-eq-text">${esc(d.specs)}</p>` : ''}
            ${d.description ? `<p class="inv-eq-desc">${esc(d.description)}</p>` : ''}
            <div class="inv-avail"><strong>${d.available}</strong><span>thiết bị khả dụng</span></div>`;

        const last = d.last_stock_in;
        const history = d.history.length
            ? d.history.map((h) => `<span>${esc(dm(h.date))} · ${esc(h.code)} · ${esc(h.text)}</span>`).join('')
            : '<span>Chưa có hoạt động nào được ghi nhận.</span>';
        $('d-info').innerHTML = `
            ${row('Vị trí lưu trữ', d.location || '—')}
            ${row('Ngày nhập gần nhất', last ? `${fmtDate(last.date)} · Thêm ${last.quantity} thiết bị` : 'Chưa ghi nhận lần nhập kho')}
            ${row('Người phụ trách', d.handler || '—')}
            <h2>Lịch sử gần nhất</h2>
            <div class="inv-history">${history}</div>
            <a class="btn-secondary as-link" href="/admin/issues?q=${encodeURIComponent(d.code)}">Xem sự cố liên quan</a>
            <a class="btn-secondary as-link" href="/admin/inventory">Về kho thiết bị</a>`;

        $('btn-edit').hidden = false;
        $('detail').hidden = false;
        $('d-error').hidden = true;
    }

    const showFatal = (msg) => {
        $('detail').hidden = true;
        $('btn-edit').hidden = true;
        $('d-error-text').textContent = msg;
        $('d-error').hidden = false;
    };

    async function load() {
        if (!Number.isInteger(id) || id <= 0) return showFatal('Đường dẫn thiết bị không hợp lệ.');
        const { ok, status, data } = await api(`/api/inventory/${id}`);
        if (!ok || !data.success) {
            return showFatal(status === 404 ? 'Không tìm thấy thiết bị này.' : (data.message || 'Không tải được thiết bị. Vui lòng thử lại.'));
        }
        render(data.data);
        if (new URLSearchParams(location.search).has('created')) history.replaceState(null, '', location.pathname + `?id=${id}`);
    }

    /* ---------- Ảnh minh họa: tải lên / đổi / xóa ngay trên trang chi tiết ---------- */
    const MAX_IMAGE = 5 * 1024 * 1024;
    const picker = document.createElement('input');
    picker.type = 'file'; picker.accept = 'image/png,image/jpeg'; picker.hidden = true;
    document.body.appendChild(picker);
    const imgMsg = (text, bad) => { const el = $('img-msg'); if (!el) return; el.textContent = text; el.hidden = !text; el.classList.toggle('is-error', Boolean(bad)); };

    picker.addEventListener('change', () => {
        const file = picker.files[0]; picker.value = '';
        if (!file) return;
        if (!/^image\/(png|jpeg)$/.test(file.type)) return imgMsg('Ảnh phải là JPG hoặc PNG.', true);
        if (file.size > MAX_IMAGE) return imgMsg('Ảnh vượt quá 5 MB.', true);
        const btn = $('btn-img'); btn.disabled = true; btn.textContent = 'Đang tải lên…';
        const reader = new FileReader();
        reader.onerror = () => { btn.disabled = false; imgMsg('Không đọc được tệp ảnh.', true); };
        reader.onload = async () => {
            const { ok, data } = await api(`/api/inventory/${id}/image`, 'PUT', { image: reader.result });
            if (!ok) { btn.disabled = false; btn.textContent = current && current.image ? 'Đổi ảnh' : 'Tải ảnh lên'; return imgMsg(data.message || 'Không tải được ảnh. Vui lòng thử lại.', true); }
            banner = 'Đã cập nhật ảnh thiết bị.';
            await load();
        };
        reader.readAsDataURL(file);
    });

    $('d-card').addEventListener('click', async (e) => {
        if (e.target.closest('#btn-img')) return picker.click();
        const rm = e.target.closest('#btn-img-remove');
        if (!rm) return;
        if (!window.confirm('Xóa ảnh minh họa của thiết bị này?')) return;
        rm.disabled = true;
        const { ok, data } = await api(`/api/inventory/${id}/image`, 'DELETE');
        if (!ok) { rm.disabled = false; return imgMsg(data.message || 'Không xóa được ảnh. Vui lòng thử lại.', true); }
        banner = 'Đã xóa ảnh thiết bị.';
        await load();
    });

    $('btn-edit').addEventListener('click', () => {
        if (!current || !window.Dialogs) return;
        window.Dialogs.editEquipment({
            code: current.code, name: current.name, location: current.location,
            description: current.description, specs: current.specs, usage_note: current.usage_note,
            onSubmit: async (v) => {
                const { ok, data } = await api(`/api/inventory/${id}`, 'PUT', {
                    name: v.name, location: v.location, description: v.description, specs: v.specs, usage_note: v.usage_note
                });
                if (!ok) throw new Error(data.message || 'Không lưu được thiết bị. Vui lòng thử lại.');
                banner = 'Đã lưu thông tin thiết bị.';
                await load();
            }
        });
    });

    load();
})();
