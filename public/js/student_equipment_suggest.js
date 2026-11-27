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

    const chip = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 3v3M15 3v3M9 18v3M15 18v3M3 9h3M3 15h3M18 9h3M18 15h3"/></svg>';
    const cart = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h8.2a1 1 0 0 0 1-.8L19 8H6"/><circle cx="9.5" cy="20" r="1.2"/><circle cx="16.5" cy="20" r="1.2"/></svg>';

    function renderOutside() {
        $('outside-list').innerHTML = outside.map(o => `
            <li class="sg-card sg-card-outside">
                <span class="sg-icon sg-icon-warn" aria-hidden="true">${cart}</span>
                <div class="sg-main">
                    <strong class="sg-name">${esc(o.name)}</strong>
                    <p class="sg-role">${esc(o.reason)}</p>
                    ${o.where ? `<span class="sg-where">Tìm ở: ${esc(o.where)}</span>` : ''}
                </div>
                <span class="sg-qty" title="Số lượng cần">× ${Number(o.qty) || 1}</span>
            </li>`).join('');
        $('outside-count').textContent = outside.length ? `${outside.length} món` : '';
        $('outside-box').hidden = !outside.length;
        const rb = $('outside-report'); rb.disabled = false; rb.textContent = 'Báo giáo viên bổ sung';
        $('outside-report-msg').hidden = true;
    }

    /* Gửi danh sách vật tư thiếu tới giáo viên quản lý qua mục Liên hệ (admin nhận thông báo) */
    async function reportOutside() {
        if (!outside.length) return;
        const idea = ($('idea-input').value.trim().replace(/\s+/g, ' ')) || 'dự án STEM';
        const subject = `Đề nghị bổ sung vật tư cho dự án: ${idea}`.slice(0, 150);
        const message = `Em dùng gợi ý AI cho ý tưởng "${idea}" và thấy kho đang thiếu các vật tư sau:\n`
            + outside.map(o => `- ${o.name} ×${Number(o.qty) || 1} (${o.reason})`).join('\n')
            + '\nNhờ thầy/cô xem giúp em có thể bổ sung hoặc hướng dẫn em cách chuẩn bị. Em cảm ơn!';
        const btn = $('outside-report'), msg = $('outside-report-msg'); btn.disabled = true;
        try {
            await T.request('/api/student/contact', 'POST', { topic: 'borrow', subject, message: message.slice(0, 2000) });
            btn.textContent = 'Đã báo giáo viên';
            msg.textContent = 'Đã gửi danh sách vật tư còn thiếu tới giáo viên quản lý. Bạn xem phản hồi ở mục Liên hệ.';
        } catch (error) {
            btn.disabled = false;
            msg.textContent = error.message || 'Chưa gửi được. Vui lòng thử lại.';
        }
        msg.hidden = false;
    }

    function render(summary) {
        renderOutside();
        const note = $('suggest-summary');
        note.textContent = summary || ''; // textContent: nội dung AI không được chèn HTML
        note.hidden = !summary;
        $('suggest-rows').innerHTML = shown.map(i => `
            <article class="sg-card${available(i) ? '' : ' is-off'}">
                <span class="sg-icon" aria-hidden="true">${chip}</span>
                <div class="sg-main">
                    <strong class="sg-name">${esc(i.name)}</strong>
                    <small class="sg-code">${esc(i.code)}</small>
                    <p class="sg-role">${esc(i.role)}</p>
                </div>
                <div class="sg-side">
                    <span class="sg-qty" title="Số lượng gợi ý">× ${Number(i.qty) || 1}</span>
                    <span class="teacher-badge ${available(i) ? 'approved' : 'draft'}">${esc(stateText(i))}</span>
                </div>
            </article>`).join('');
        $('suggest-count').textContent = shown.length ? `${shown.length} thiết bị` : '';
        $('suggest-table').hidden = !shown.length;
        $('suggest-use').hidden = !shown.some(available);
        $('suggest-result').hidden = false;
        $('suggest-empty').hidden = Boolean(shown.length);
        $('suggest-empty').textContent = outside.length ? 'Kho hiện chưa có thiết bị phù hợp với ý tưởng này. Xem các vật tư cần bổ sung bên dưới và báo giáo viên.' : 'Kho chưa có thiết bị phù hợp với ý tưởng này. Hãy thử mô tả rõ hơn hoặc hỏi giáo viên quản lý.';
        $('suggest-actions').hidden = !shown.some(available);
    }

    async function create() {
        const idea = $('idea-input').value.trim();
        if (idea.length < 3) { T.message('Hãy mô tả ý tưởng của bạn trước khi tạo gợi ý.', true); return $('idea-input').focus(); }
        if (busy) return;
        busy = true; T.message('');
        const btn = $('idea-submit'); btn.disabled = true; btn.textContent = 'Đang tạo gợi ý…';
        try {
            const data = await T.request('/api/student/equipment/suggest', 'POST', { idea });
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
        const lines = [outside.length && 'Vật tư tự chuẩn bị ngoài kho: ' + outside.map(o => `${o.name} ×${Number(o.qty) || 1}`).join(', ')].filter(Boolean);
        window.BorrowCart.setDraft({ purpose: idea, note: lines.join('\n') });
        location.href = window.BorrowCart.URL;
    }

    $('idea-submit').addEventListener('click', create);
    $('suggest-use').addEventListener('click', useSuggestion);
    $('outside-report').addEventListener('click', reportOutside);
})();
