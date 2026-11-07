/* ===== student_equipment_detail.js — Chi tiết thiết bị (học sinh) =====
 * GET /api/student/equipment/:id — mở từ danh sách thiết bị qua /student/equipment-detail?id=….
 * Giỏ phiếu dùng chung BorrowCart (cùng trang danh sách). Thông số lấy từ cột `specs`: mỗi dòng "Tên: giá trị". */
(function () {
    'use strict';
    const T = window.Teacher, { $, esc } = T;
    const id = Number(new URLSearchParams(location.search).get('id'));
    const cart = window.BorrowCart.load();
    let item = null;

    const BLOCKED = ['maintenance', 'inactive', 'retired', 'broken'];
    const available = i => i.available_quantity > 0 && !BLOCKED.includes(i.status);
    const stateText = i => available(i) ? 'Có thể mượn' : i.status === 'maintenance' ? 'Đang bảo dưỡng' : i.available_quantity < 1 ? 'Hết thiết bị' : 'Tạm ngừng cho mượn';
    const boxIcon = '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m3 7 9-4 9 4v10l-9 4-9-4zM3 7l9 5 9-5M12 12v9"/></svg>';

    /* "Điện áp hoạt động: 5 V" → { label, value }; dòng không có dấu ":" được giữ lại như đoạn văn thường. */
    function parseSpecs(text) {
        const rows = [], notes = [];
        String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean).forEach(line => {
            const at = line.indexOf(':');
            const label = at > 0 ? line.slice(0, at).trim() : '', value = at > 0 ? line.slice(at + 1).trim() : '';
            if (label && value && label.length <= 60) rows.push({ label, value }); else notes.push(line);
        });
        return { rows, notes };
    }

    function renderAddButton() {
        const btn = $('equipment-add'), inCart = cart.has(item.id);
        btn.disabled = !available(item) || inCart;
        btn.textContent = inCart ? 'Đã thêm vào phiếu mượn' : available(item) ? 'Thêm vào phiếu mượn' : stateText(item);
    }

    function render() {
        const sub = [item.code, item.category || 'Khác', item.location].filter(Boolean).join(' · ');
        document.title = `${item.name} - Học sinh`;
        $('shell-crumb').textContent = item.name;
        $('equipment-title').textContent = item.name;
        $('equipment-subtitle').textContent = sub;

        const okImage = item.image && /^\/uploads\/equipment\/[\w.-]+$/.test(item.image);
        $('equipment-summary').innerHTML = `
            <div class="equipment-identity">
                ${okImage
                    ? `<img class="teacher-equipment-image" src="${esc(item.image)}" alt="${esc(item.name)}">`
                    : `<div class="teacher-equipment-placeholder">${boxIcon}</div>`}
                <span class="teacher-badge ${available(item) ? 'approved' : 'draft'}">${esc(stateText(item))}</span>
            </div>
            <h2 class="equipment-name">${esc(item.name)}</h2>
            <small>${esc(item.code)} · ${esc(item.category || 'Khác')}</small>
            <p>${esc(item.description || 'Chưa có mô tả thiết bị.')}</p>
            <p><strong class="teacher-stat">${item.available_quantity}</strong>thiết bị khả dụng</p>`;

        const { rows, notes } = parseSpecs(item.specs);
        $('equipment-specs').innerHTML = rows.map(r => `<div class="loan-row"><dt>${esc(r.label)}</dt><dd>${esc(r.value)}</dd></div>`).join('')
            + notes.map(n => `<p class="equipment-spec-text">${esc(n)}</p>`).join('')
            || '<p class="equipment-spec-text">Chưa có thông số cho thiết bị này.</p>';

        const usage = String(item.usage_note || '').trim();
        $('equipment-usage').hidden = !usage;
        $('equipment-usage-text').textContent = usage; // textContent + white-space: pre-line → giữ xuống dòng, không chèn HTML
        renderAddButton();
    }

    async function load() {
        if (!Number.isInteger(id) || id <= 0) throw new Error('Không tìm thấy thiết bị. Hãy mở thiết bị từ danh sách thiết bị.');
        item = (await T.request(`/api/student/equipment/${id}`)).data;
        render();
        $('equipment-body').hidden = false;
    }

    $('equipment-add').addEventListener('click', () => {
        if (!item || !available(item)) return;
        cart.set(item.id, 1);
        window.BorrowCart.save(cart);
        renderAddButton();
        T.message('Đã thêm thiết bị vào phiếu mượn.');
    });
    T.load(load);
})();
