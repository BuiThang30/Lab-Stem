/* ===== student_equipment_suggest.js — Gợi ý thiết bị từ ý tưởng (học sinh) =====
 * POST /api/student/equipment/suggest { idea } → Gemini chọn thiết bị trong kho kèm vai trò, số lượng và kết luận ngắn.
 * "Dùng gợi ý để tạo phiếu" đưa các thiết bị còn mượn được vào BorrowCart rồi chuyển sang /student/borrow-new. */
(function () {
    'use strict';
    const T = window.Teacher, { $, esc } = T;
    const BLOCKED = ['maintenance', 'inactive', 'retired', 'broken'];
    let shown = [], busy = false;

    const available = i => i.available_quantity > 0 && !BLOCKED.includes(i.status);
    const stateText = i => available(i) ? 'Có thể mượn' : i.status === 'maintenance' ? 'Đang bảo dưỡng' : i.available_quantity < 1 ? 'Hết thiết bị' : 'Tạm ngừng cho mượn';

    function render(summary) {
        const note = $('suggest-summary');
        note.textContent = summary || ''; // textContent: nội dung AI không được chèn HTML
        note.hidden = !summary;
        $('suggest-rows').innerHTML = shown.map(i => `
            <div class="suggest-row" role="row">
                <div class="borrow-cell" role="cell"><span class="borrow-title">${esc(i.name)}</span><small>${esc(i.code)}</small></div>
                <div class="borrow-cell" role="cell" data-label="Vai trò trong dự án"><span>${esc(i.role)}</span></div>
                <div class="borrow-cell" role="cell" data-label="Số lượng gợi ý"><span>${Number(i.qty) || 1}</span></div>
                <div class="borrow-cell" role="cell"><span class="teacher-badge ${available(i) ? 'approved' : 'draft'}">${esc(stateText(i))}</span></div>
            </div>`).join('') || T.empty('Kho chưa có thiết bị phù hợp với ý tưởng này. Hãy thử mô tả rõ hơn hoặc hỏi giáo viên quản lý.');
        $('suggest-table').hidden = !shown.length;
        $('suggest-use').hidden = !shown.some(available);
        $('suggest-result').hidden = false;
    }

    async function create() {
        const idea = $('idea-input').value.trim();
        if (idea.length < 3) { T.message('Hãy mô tả ý tưởng của bạn trước khi tạo gợi ý.', true); return $('idea-input').focus(); }
        if (busy) return;
        busy = true; T.message('');
        const btn = $('idea-submit'); btn.disabled = true; btn.textContent = 'Đang tạo gợi ý…';
        try {
            const data = await T.request('/api/student/equipment/suggest', 'POST', { idea });
            shown = data.items || [];
            render(data.summary);
        } catch (error) {
            T.message(error.message || 'Không tạo được gợi ý. Vui lòng thử lại.', true);
        } finally {
            busy = false; btn.disabled = false; btn.textContent = 'Tạo gợi ý';
        }
    }

    function useSuggestion() {
        const usable = shown.filter(available);
        if (!usable.length) return T.message('Không có thiết bị nào trong gợi ý có thể mượn lúc này.', true);
        const cart = window.BorrowCart.load();
        usable.forEach(i => cart.set(i.id, Math.max(1, Math.min(Number(i.qty) || 1, i.available_quantity))));
        window.BorrowCart.save(cart);
        location.href = window.BorrowCart.URL;
    }

    $('idea-submit').addEventListener('click', create);
    $('suggest-use').addEventListener('click', useSuggestion);
})();
