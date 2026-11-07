(function () {
    'use strict';
    const T = window.Teacher, { $, esc, fmtDate } = T;
    let items = [], borrows = [], limit = 3, ideaSearch = false;
    const cart = new Map();
    document.addEventListener('shell:ready', () => renderCart());
    const available = i => i.available_quantity > 0 && !['maintenance', 'inactive', 'retired', 'broken'].includes(i.status);
    const normalize = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
    const boxIcon = '<svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m3 7 9-4 9 4v10l-9 4-9-4zM3 7l9 5 9-5M12 12v9"/></svg>';
    function render() {
        const q = normalize($('equipment-search').value.trim());
        const words = q.split(/\W+/).filter(w => w.length > 1 && !['buoi', 'hoc', 'thuc', 'hanh', 'lam', 'voi', 'cho', 'cua', 'cac', 'mot', 'tu', 've', 'tuong', 'thiet', 'bi'].includes(w));
        const filtered = items.filter(i => (ideaSearch ? words.some(w => normalize(`${i.name} ${i.category} ${i.description}`).includes(w)) : normalize(`${i.name} ${i.code}`).includes(q))
            && (!$('equipment-category').value || i.category === $('equipment-category').value)
            && (!$('equipment-state').value || available(i) === ($('equipment-state').value === 'available')));
        $('equipment-count').textContent = `${filtered.length} thiết bị · Các trạng thái khả dụng khác nhau`;
        $('equipment-list').innerHTML = filtered.slice(0, limit).map(i => `<article class="card teacher-equipment-card">
            ${i.image && /^\/uploads\/equipment\/[\w.-]+$/.test(i.image) ? `<img class="teacher-equipment-image" src="${esc(i.image)}" alt="${esc(i.name)}" loading="lazy">` : `<div class="teacher-equipment-placeholder">${boxIcon}</div>`}
            <span class="teacher-badge ${available(i) ? 'approved' : 'draft'}">${available(i) ? 'Có thể mượn' : i.status === 'maintenance' ? 'Đang bảo dưỡng' : 'Tạm ngừng cho mượn'}</span>
            <h3>${esc(i.name)}</h3><small>${esc(i.code)} · ${esc(i.category || 'Khác')}</small><p>${esc(i.description || 'Chưa có mô tả thiết bị.')}</p>
            <p><strong class="teacher-stat">${i.available_quantity}</strong> thiết bị khả dụng</p>
            <button type="button" class="btn-primary" data-add="${i.id}" ${!available(i) || cart.has(i.id) ? 'disabled' : ''}>${cart.has(i.id) ? 'Đã thêm vào phiếu' : available(i) ? 'Thêm vào phiếu' : 'Tạm ngừng cho mượn'}</button></article>`).join('') || T.empty('Không tìm thấy thiết bị phù hợp.');
        $('equipment-more').hidden = filtered.length <= limit;
    }
    function renderCart() {
        $('cart-count').textContent = `Phiếu mượn (${cart.size})`;
        $('cart-summary').textContent = `${cart.size} loại thiết bị đã chọn · Người mượn: ${document.getElementById('shell-fullname').textContent}`;
        $('cart-items').innerHTML = [...cart].map(([id, qty]) => {
            const item = items.find(i => i.id === id);
            return `<div class="teacher-cart-row teacher-list-item"><div><h3>${esc(item.name)}</h3><small>${item.available_quantity} thiết bị khả dụng</small></div><label class="field"><span>Số lượng</span><input type="number" min="1" max="${item.available_quantity}" value="${qty}" data-quantity="${id}" aria-label="Số lượng ${esc(item.name)}" required></label><button type="button" class="btn-secondary" data-remove="${id}" aria-label="Bỏ ${esc(item.name)} khỏi phiếu">Bỏ</button></div>`;
        }).join('') || T.empty('Chưa chọn thiết bị. Thêm thiết bị từ kho vào phiếu.');
        $('borrow-submit').disabled = !cart.size;
    }
    function renderBorrows() {
        $('borrow-history').innerHTML = borrows.map(b => `<article class="card">${T.badge(b.status)}<h3>${esc(b.purpose)}</h3><small>${esc(b.ticket_code)} · Hạn trả ${fmtDate(b.expected_return_date)}</small><p>${b.items.map(i => `${esc(i.name)} × ${i.quantity}`).join('<br>')}</p>${b.reject_reason || b.admin_note ? `<p>${esc(b.reject_reason || b.admin_note)}</p>` : ''}<button type="button" class="btn-secondary" data-borrow="${b.id}">Xem phiếu mượn</button></article>`).join('') || T.empty('Bạn chưa có phiếu mượn thiết bị.');
        $('recent-borrows').innerHTML = [...$('borrow-history').children].slice(0, 3).map(el => el.outerHTML).join('');
    }
    async function load() {
        const [catalog, history] = await Promise.all([T.request('/api/teacher/equipment'), T.request('/api/teacher/borrows')]);
        items = catalog.data; borrows = history.data;
        $('equipment-category').innerHTML = '<option value="">Tất cả danh mục</option>' + [...new Set(items.map(i => i.category).filter(Boolean))].map(c => `<option>${esc(c)}</option>`).join('');
        render(); renderCart(); renderBorrows();
    }
    document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => {
        document.querySelectorAll('[data-view]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        $('catalog-section').hidden = b.dataset.view !== 'catalog'; $('borrow-history').hidden = b.dataset.view !== 'borrows';
    }));
    for (const id of ['equipment-search', 'equipment-category', 'equipment-state']) $(id).addEventListener(id === 'equipment-search' ? 'input' : 'change', () => { if (id === 'equipment-search') ideaSearch = false; limit = 3; render(); });
    $('continue-equipment').addEventListener('click', () => document.querySelector('[data-view="catalog"]').click());
    $('equipment-more').addEventListener('click', () => { limit += 3; render(); });
    $('equipment-suggest').addEventListener('click', () => Dialog.open({ title: 'Gợi ý thiết bị từ ý tưởng',
        subtitle: 'Nhập từ khóa của bài thực hành để tìm thiết bị liên quan trong kho.',
        fields: [{ name: 'idea', label: 'Ý tưởng buổi học', required: true, maxlength: 200, placeholder: 'Ví dụ: robot, Arduino, cảm biến' }],
        submit: { label: 'Tìm thiết bị phù hợp' }, onSubmit: values => {
            ideaSearch = true; $('equipment-search').value = values.idea.trim(); $('equipment-category').value = $('equipment-state').value = '';
            document.querySelector('[data-view="catalog"]').click(); limit = 3; render();
            $('equipment-search').focus();
        } }));
    $('equipment-list').addEventListener('click', e => { const b = e.target.closest('[data-add]'); if (b) { cart.set(Number(b.dataset.add), 1); renderCart(); render(); T.message('Đã thêm thiết bị vào phiếu mượn.'); } });
    $('cart-items').addEventListener('click', e => { const b = e.target.closest('[data-remove]'); if (b) { cart.delete(Number(b.dataset.remove)); renderCart(); render(); } });
    $('cart-items').addEventListener('input', e => { if (e.target.dataset.quantity) cart.set(Number(e.target.dataset.quantity), Number(e.target.value)); });
    $('borrow-return').min = T.today();
    $('borrow-form').addEventListener('submit', async e => {
        e.preventDefault(); $('borrow-error').hidden = true; $('borrow-submit').disabled = true;
        try {
            const result = await T.request('/api/teacher/borrows', 'POST', { expected_return_date: $('borrow-return').value, purpose: $('borrow-purpose').value,
                items: [...cart].map(([equipment_id, quantity]) => ({ equipment_id, quantity })) });
            cart.clear(); $('borrow-form').reset(); renderCart(); render();
            borrows = (await T.request('/api/teacher/borrows')).data; renderBorrows();
            T.message(`Đã gửi phiếu ${result.data.ticket_code}. Chờ quản lý phê duyệt trước khi nhận thiết bị.`);
            $('page-message').scrollIntoView({ block: 'center' });
        } catch (error) { $('borrow-error').textContent = error.message; $('borrow-error').hidden = false; $('borrow-error').focus(); }
        finally { $('borrow-submit').disabled = !cart.size; }
    });
    document.addEventListener('click', e => {
        const b = e.target.closest('[data-borrow]'); if (!b) return;
        const row = borrows.find(x => x.id === Number(b.dataset.borrow));
        Dialog.open({ title: row.ticket_code, subtitle: T.labels[row.status], fields: [
            { type: 'info', rows: [{ label: 'Mục đích', value: row.purpose }, { label: 'Hạn trả', value: fmtDate(row.expected_return_date) }, { label: 'Phản hồi', value: row.reject_reason || row.admin_note || 'Chưa có phản hồi' }] },
            { type: 'table', columns: ['Thiết bị', 'Yêu cầu', 'Đã giao', 'Đã trả'], rows: row.items.map(i => [i.name, i.quantity, i.delivered_qty || 0, i.returned_qty || 0]) }
        ] });
    });
    T.load(load);
    if (new URLSearchParams(location.search).get('view') === 'borrows') document.querySelector('[data-view="borrows"]').click();
})();
