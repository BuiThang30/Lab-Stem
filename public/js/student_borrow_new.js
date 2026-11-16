/* ===== student_borrow_new.js — Tạo yêu cầu mượn thiết bị (học sinh) =====
 * Dữ liệu từ DB: GET /api/profile (họ tên, lớp) · GET /api/student/equipment (tên, tồn kho)
 *                GET /api/student/borrows (kiểm tra phiếu quá hạn) · gửi: POST /api/student/borrows
 * Giỏ thiết bị (id + số lượng) đến từ trang Thiết bị qua BorrowCart (sessionStorage). */
(function () {
    'use strict';
    const T = window.Teacher, { $, esc, fmtDate } = T;
    const BLOCKED = ['maintenance', 'inactive', 'retired', 'broken'];

    let equipment = new Map();      // id → thiết bị (từ DB)
    let cart = new Map();           // id → số lượng
    let overdueCodes = [];          // mã các phiếu đang quá hạn của học sinh
    let submitting = false;

    const borrowable = e => !!e && e.available_quantity > 0 && !BLOCKED.includes(e.status);
    const plural = n => String(n);

    function stepperIcon(path) {
        return `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">${path}</svg>`;
    }

    function renderItems(focusSel) {
        const rows = [...cart].map(([id, qty]) => {
            const e = equipment.get(id);
            const ok = borrowable(e);
            const max = ok ? e.available_quantity : 0;
            return `
            <div class="borrow-item${ok ? '' : ' unavailable'}">
                <div class="borrow-item-info">
                    <span class="borrow-item-name">${esc(e.name)}</span>
                    <small>${esc(e.code)} · ${ok ? `Còn ${e.available_quantity} thiết bị khả dụng` : (e.status === 'maintenance' ? 'Đang bảo dưỡng' : e.available_quantity < 1 ? 'Hết thiết bị' : 'Tạm ngừng cho mượn')}</small>
                </div>
                <div class="student-stepper" role="group" aria-label="Số lượng ${esc(e.name)}">
                    <button type="button" data-dec="${id}" aria-label="Giảm số lượng ${esc(e.name)}" ${qty <= 1 || !ok ? 'disabled' : ''}>${stepperIcon('<path d="M5 12h14"/>')}</button>
                    <span class="student-stepper-qty" aria-live="polite">${ok ? qty : 0}</span>
                    <button type="button" data-inc="${id}" aria-label="Tăng số lượng ${esc(e.name)}" ${!ok || qty >= max ? 'disabled' : ''}>${stepperIcon('<path d="M12 5v14M5 12h14"/>')}</button>
                </div>
                <button type="button" class="borrow-item-remove" data-remove="${id}" aria-label="Bỏ ${esc(e.name)} khỏi phiếu">Bỏ</button>
            </div>`;
        });
        $('cart-list').innerHTML = rows.join('')
            || `<p class="teacher-empty">Phiếu chưa có thiết bị nào. Chọn thiết bị từ kho để thêm vào phiếu.</p>`;
        if (focusSel) { const el = $('cart-list').querySelector(focusSel); if (el && !el.disabled) el.focus(); }
    }

    function renderSummary() {
        const kinds = cart.size;
        const qty = [...cart.values()].reduce((a, b) => a + b, 0);
        $('s-items').textContent = kinds ? `${plural(kinds)} loại · ${plural(qty)} thiết bị` : '—';
        $('s-from').textContent = fmtDate($('f-from').value) || '—';
        $('s-to').textContent = fmtDate($('f-to').value) || '—';
    }

    // Điều kiện chặn cứng nút Gửi (lỗi nhập liệu khác báo khi bấm Gửi)
    function blocker() {
        if (overdueCodes.length) return `Bạn còn phiếu mượn quá hạn (${overdueCodes.join(', ')}). Hãy trả thiết bị trước khi mượn tiếp.`;
        if (!cart.size) return '';
        const bad = [...cart.keys()].map(id => equipment.get(id)).find(e => !borrowable(e));
        return bad ? `Thiết bị "${bad.name}" hiện không thể mượn. Hãy bỏ khỏi phiếu để tiếp tục.` : '';
    }

    function refresh(focusSel) {
        renderItems(focusSel); renderSummary();
        const block = blocker();
        showError(block);
        $('submit-borrow').disabled = submitting || !cart.size || !$('f-agree').checked || !!block;
    }

    function showError(text) {
        const el = $('form-error');
        el.textContent = text || '';
        el.hidden = !text;
    }

    function validate() {
        const purpose = $('f-purpose').value.trim(), from = $('f-from').value, to = $('f-to').value, today = T.today();
        if (!cart.size) return 'Hãy chọn ít nhất một thiết bị.';
        if (!purpose) return 'Nhập mục đích mượn.';
        if (!from || from < today) return 'Ngày nhận dự kiến phải từ hôm nay.';
        if (!to) return 'Chọn ngày trả dự kiến.';
        if (to < from) return 'Ngày trả dự kiến không được trước ngày nhận.';
        return '';
    }

    async function submit() {
        const block = blocker(); if (block) return showError(block);
        const error = validate(); if (error) return showError(error);
        submitting = true; $('submit-borrow').disabled = true; showError('');
        try {
            const r = await T.request('/api/student/borrows', 'POST', {
                purpose: $('f-purpose').value.trim(),
                borrow_date: $('f-from').value,
                expected_return_date: $('f-to').value,
                note: $('f-note').value.trim(),
                items: [...cart].map(([equipment_id, quantity]) => ({ equipment_id, quantity }))
            });
            window.BorrowCart.clear();
            // Popup "Đã gửi yêu cầu mượn": Đóng → danh sách phiếu · Xem phiếu vừa gửi → trang chi tiết
            Dialogs.requestSent({
                ticketCode: r.data.ticket_code,
                onView: () => { location.href = `/student/borrow-detail?id=${r.data.id}`; },
                onClose: () => { location.href = `/student/borrows?sent=${encodeURIComponent(r.data.ticket_code)}`; }
            });
        } catch (e) {
            submitting = false;
            showError(e.message);
            // Có thể tồn kho vừa đổi → nạp lại để người mượn thấy số liệu mới
            try { await loadEquipment(); } catch (_) { /* giữ nguyên */ }
            refresh();
            showError(e.message);
        }
    }

    async function loadEquipment() {
        const items = (await T.request('/api/student/equipment')).data;
        equipment = new Map(items.map(i => [i.id, i]));
        // Bỏ thiết bị không còn trong DB; kẹp số lượng theo tồn kho hiện tại
        for (const [id, qty] of [...cart]) {
            const e = equipment.get(id);
            if (!e) cart.delete(id);
            else if (borrowable(e) && qty > e.available_quantity) cart.set(id, e.available_quantity);
        }
        window.BorrowCart.save(cart);
    }

    async function load() {
        cart = window.BorrowCart.load();
        const [profile, , borrows] = await Promise.all([
            T.request('/api/profile'), loadEquipment(), T.request('/api/student/borrows')
        ]);
        $('f-name').value = profile.data.full_name || '';
        $('f-class').value = profile.data.class_name || '';
        if (!profile.data.class_name) $('f-class').placeholder = 'Chưa có thông tin lớp';
        overdueCodes = borrows.data.filter(b => b.display_status === 'overdue').map(b => b.ticket_code);

        const draft = window.BorrowCart.takeDraft();   // từ "Dùng gợi ý để tạo phiếu"
        if (draft) {
            if (!$('f-purpose').value) $('f-purpose').value = draft.purpose.slice(0, 200);
            if (!$('f-note').value) $('f-note').value = draft.note.slice(0, 1000);
        }
        const today = T.today();
        $('f-from').min = today; $('f-from').value = today;
        $('f-to').min = today;
        refresh();
    }

    $('f-from').addEventListener('change', () => {
        const from = $('f-from').value || T.today();
        $('f-to').min = from;
        if ($('f-to').value && $('f-to').value < from) $('f-to').value = '';
        refresh();
    });
    $('f-to').addEventListener('change', () => refresh());
    $('f-agree').addEventListener('change', () => refresh());
    ['f-purpose', 'f-note'].forEach(id => $(id).addEventListener('input', () => { if (!blocker()) showError(''); }));

    $('cart-list').addEventListener('click', e => {
        const inc = e.target.closest('[data-inc]'), dec = e.target.closest('[data-dec]'), rm = e.target.closest('[data-remove]');
        if (inc) {
            const id = Number(inc.dataset.inc), max = (equipment.get(id) || {}).available_quantity || 0;
            cart.set(id, Math.min(max, (cart.get(id) || 1) + 1));
        } else if (dec) {
            const id = Number(dec.dataset.dec);
            cart.set(id, Math.max(1, (cart.get(id) || 1) - 1));
        } else if (rm) {
            cart.delete(Number(rm.dataset.remove));
        } else return;
        window.BorrowCart.save(cart);
        const btn = inc || dec;
        refresh(btn ? `[${inc ? 'data-inc' : 'data-dec'}="${(inc || dec).dataset[inc ? 'inc' : 'dec']}"]` : '');
    });
    $('submit-borrow').addEventListener('click', submit);
    T.load(load);
})();
