/* ===== student_equipment_suggest.js — Gợi ý thiết bị từ ý tưởng (học sinh) =====
 * POST /api/student/equipment/suggest { idea } → Gemini chọn thiết bị trong kho kèm vai trò, số lượng và kết luận ngắn.
 * "Dùng gợi ý để tạo phiếu" đưa các thiết bị còn mượn được vào BorrowCart rồi chuyển sang /student/borrow-new. */
(function () {
    'use strict';
    const T = window.Teacher, { $, esc } = T;
    const BLOCKED = ['maintenance', 'inactive', 'retired', 'broken'];
    let shown = [], outside = [], busy = false;

    const available = i => i.available_quantity > 0 && !BLOCKED.includes(i.status);
    const stateText = i => available(i) ? 'Có thể mượn' : i.status === 'maintenance' ? 'Đang bảo dưỡng' : i.available_quantity < 1 ? 'Hết thiết bị' : 'Tạm ngừng cho mượn';

    function renderOutside() {
        $('outside-list').innerHTML = outside.map(o => `<li><strong>${esc(o.name)}</strong> × ${Number(o.qty) || 1} — ${esc(o.reason)}${o.where ? ` <small>(Tìm ở: ${esc(o.where)})</small>` : ''}</li>`).join('');
        $('outside-box').hidden = !outside.length;
    }

    async function loadSessions() {
        try {
            const data = await T.request('/api/student/dashboard');
            const sel = $('session-select');
            (data.sessions || []).forEach(s => {
                const o = document.createElement('option');
                o.value = s.id; o.textContent = `${T.fmtDate(s.usage_date)} ${String(s.start_time).slice(0, 5)} · ${s.lesson_name || s.purpose || 'Buổi học STEM'}`;
                sel.appendChild(o);
            });
        } catch (e) { /* không có lịch vẫn dùng được trang */ }
    }

    function render(summary) {
        renderOutside();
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
            const data = await T.request('/api/student/equipment/suggest', 'POST', { idea, booking_id: $('session-select').value || undefined });
            shown = data.items || []; outside = data.outside || [];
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
        const idea = $('idea-input').value.trim();
        const sel = $('session-select'), lesson = sel.value ? sel.options[sel.selectedIndex].textContent : '';
        const lines = [lesson && `Buổi học: ${lesson}`,
            outside.length && 'Vật tư tự chuẩn bị ngoài kho: ' + outside.map(o => `${o.name} ×${Number(o.qty) || 1}`).join(', ')].filter(Boolean);
        window.BorrowCart.setDraft({ purpose: idea, note: lines.join('\n') });
        location.href = window.BorrowCart.URL;
    }

    loadSessions();
    $('idea-submit').addEventListener('click', create);
    $('suggest-use').addEventListener('click', useSuggestion);
})();
