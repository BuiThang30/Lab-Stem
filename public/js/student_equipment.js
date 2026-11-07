/* ===== student_equipment.js — Thiết bị (học sinh) =====
 * GET /api/student/equipment. Giỏ phiếu lưu bằng BorrowCart; bấm "Phiếu mượn" chuyển sang /student/borrow-new để gửi yêu cầu. */
(function () {
    'use strict';
    const T = window.Teacher, { $, esc, fmtDate } = T;
    const PAGE = 6;
    let items = [], limit = PAGE, ideaWords = null, category = '', onlyAvailable = false;
    const cart = window.BorrowCart.load(); // equipment_id → số lượng (giữ khi chuyển trang)

    const available = i => i.available_quantity > 0 && !['maintenance', 'inactive', 'retired', 'broken'].includes(i.status);
    const normalize = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
    const STOP = ['buoi', 'hoc', 'thuc', 'hanh', 'lam', 'voi', 'cho', 'cua', 'cac', 'mot', 'tu', 've', 'tuong', 'thiet', 'bi', 'du', 'an'];
    const boxIcon = '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m3 7 9-4 9 4v10l-9 4-9-4zM3 7l9 5 9-5M12 12v9"/></svg>';
    const stateText = i => available(i) ? 'Có thể mượn' : i.status === 'maintenance' ? 'Đang bảo dưỡng' : i.available_quantity < 1 ? 'Hết thiết bị' : 'Tạm ngừng cho mượn';

    function filtered() {
        const q = normalize($('equipment-search').value.trim());
        return items.filter(i => {
            const hit = ideaWords
                ? ideaWords.some(w => normalize(`${i.name} ${i.category} ${i.description} ${i.specs}`).includes(w))
                : normalize(`${i.name} ${i.code}`).includes(q);
            return hit && (!category || i.category === category) && (!onlyAvailable || available(i));
        });
    }

    function renderChips() {
        const cats = [...new Set(items.map(i => i.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'vi'));
        const chip = (label, attrs, on) => `<button type="button" class="teacher-chip" ${attrs} aria-pressed="${on}">${esc(label)}</button>`;
        $('equipment-chips').innerHTML = chip('Tất cả', 'data-cat=""', !category && !onlyAvailable)
            + cats.map(c => chip(c, `data-cat="${esc(c)}"`, category === c)).join('')
            + chip('Còn thiết bị', 'data-available="1"', onlyAvailable);
    }

    function render() {
        const list = filtered();
        const label = [category, onlyAvailable ? 'Còn thiết bị' : '', ideaWords ? 'Gợi ý từ ý tưởng' : ''].filter(Boolean).join(', ');
        $('equipment-count').textContent = `${list.length} thiết bị${label ? ' · Đang lọc: ' + label : ''}`;
        $('equipment-list').innerHTML = list.slice(0, limit).map(i => `
            <article class="card teacher-equipment-card">
                ${i.image && /^\/uploads\/equipment\/[\w.-]+$/.test(i.image)
                    ? `<img class="teacher-equipment-image" src="${esc(i.image)}" alt="${esc(i.name)}" loading="lazy">`
                    : `<div class="teacher-equipment-placeholder">${boxIcon}</div>`}
                <span class="teacher-badge ${available(i) ? 'approved' : 'draft'}">${stateText(i)}</span>
                <h3><button type="button" data-detail="${i.id}">${esc(i.name)}</button></h3>
                <small>${esc(i.code)} · ${esc(i.category || 'Khác')}</small>
                <p>${esc(i.description || 'Chưa có mô tả thiết bị.')}</p>
                <p><strong class="teacher-stat">${i.available_quantity}</strong>thiết bị khả dụng</p>
                <button type="button" class="btn-primary" data-add="${i.id}" ${!available(i) || cart.has(i.id) ? 'disabled' : ''}>${cart.has(i.id) ? 'Đã thêm vào phiếu' : available(i) ? 'Thêm vào phiếu' : stateText(i)}</button>
            </article>`).join('') || T.empty('Không tìm thấy thiết bị phù hợp.');
        $('equipment-more').hidden = list.length <= limit;
        $('open-cart').textContent = `Phiếu mượn (${cart.size})`;
    }

    function detail(i) {
        Dialog.open({ title: i.name, subtitle: `${i.code} · ${i.category || 'Khác'}`,
            fields: [{ type: 'info', rows: [
                { label: 'Tình trạng', value: stateText(i) },
                { label: 'Khả dụng', value: `${i.available_quantity} / ${i.total_quantity}` },
                { label: 'Mô tả', value: i.description || 'Chưa có mô tả thiết bị.' },
                { label: 'Thông số', value: i.specs || '—' }
            ] }], cancelLabel: 'Đóng' });
    }

    function openCart() {
        if (!cart.size) return T.message('Phiếu mượn đang trống. Hãy thêm thiết bị từ danh sách.');
        window.BorrowCart.save(cart);
        location.href = window.BorrowCart.URL;
    }

    async function load() {
        items = (await T.request('/api/student/equipment')).data;
        for (const id of [...cart.keys()]) if (!items.some(i => i.id === id)) cart.delete(id); // thiết bị đã bị xóa khỏi kho
        window.BorrowCart.save(cart);
        renderChips(); render();
    }

    $('equipment-search').addEventListener('input', () => { ideaWords = null; limit = PAGE; render(); });
    $('equipment-chips').addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.hasAttribute('data-available')) onlyAvailable = !onlyAvailable;
        else { category = b.dataset.cat; if (!category) onlyAvailable = false; }
        limit = PAGE; renderChips(); render();
    });
    $('equipment-more').addEventListener('click', () => { limit += PAGE; render(); });
    $('equipment-list').addEventListener('click', e => {
        const add = e.target.closest('[data-add]'), d = e.target.closest('[data-detail]');
        if (add) { cart.set(Number(add.dataset.add), 1); window.BorrowCart.save(cart); render(); T.message('Đã thêm thiết bị vào phiếu mượn.'); }
        else if (d) detail(items.find(i => i.id === Number(d.dataset.detail)));
    });
    $('open-cart').addEventListener('click', openCart);
    $('equipment-suggest').addEventListener('click', () => Dialog.open({ title: 'Gợi ý thiết bị từ ý tưởng',
        subtitle: 'Nhập từ khóa của bài thực hành hoặc dự án để tìm thiết bị liên quan trong kho.',
        fields: [{ name: 'idea', label: 'Ý tưởng của bạn', required: true, maxlength: 200, placeholder: 'Ví dụ: robot, Arduino, cảm biến' }],
        submit: { label: 'Tìm thiết bị phù hợp' },
        onSubmit: v => {
            const words = normalize(v.idea).split(/\W+/).filter(w => w.length > 1 && !STOP.includes(w));
            if (!words.length) throw new Error('Hãy nhập từ khóa cụ thể hơn, ví dụ "cảm biến" hoặc "robot".');
            ideaWords = words; $('equipment-search').value = v.idea.trim(); category = ''; onlyAvailable = false; limit = PAGE;
            renderChips(); render();
        } }));
    T.load(load);
})();
