/* ===== live-status.js — Trạng thái phòng STEM & tồn kho thiết bị theo thời gian thực =====
 * Dùng cho giáo viên / học sinh / admin: xem mọi lúc mọi nơi, không cần đến trực tiếp phòng quản lý.
 * Gắn vào trang: <div id="live-status"></div> + <script src="/js/components/live-status.js">.
 * Tự làm mới mỗi 30 giây (tạm dừng khi tab ẩn). Dữ liệu: GET /api/bookings/status. */
(function () {
    'use strict';
    const root = document.getElementById('live-status');
    if (!root) return;
    const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const dm = (d) => d.slice(8, 10) + '/' + d.slice(5, 7);
    const role = (document.getElementById('app-shell') || {}).dataset ? document.getElementById('app-shell').dataset.role : '';
    const equipHref = role === 'teacher' ? '/teacher/equipment' : role === 'student' ? '/student/equipment' : '/admin/inventory';
    const scheduleHref = role === 'teacher' ? '/teacher/schedule' : role === 'student' ? '/student/schedule' : '/admin/schedule';

    if (!document.getElementById('live-status-style')) {
        const st = document.createElement('style');
        st.id = 'live-status-style';
        st.textContent = `
        .ls-card{background:var(--surface-default,#fff);border:1px solid var(--border-subtle,#e5e7eb);border-radius:var(--radius-12,12px);padding:18px 22px;margin-bottom:var(--space-16,16px)}
        .teacher-stack .ls-card{margin-bottom:0}
        .ls-head{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px 12px;margin-bottom:14px}
        .ls-head h2{margin:0;font-size:18px}
        .ls-time{color:var(--text-secondary,#6b7280);font-size:12px}
        .ls-body{display:grid;grid-template-columns:minmax(0,1.6fr) minmax(0,1fr);gap:14px;align-items:stretch}
        .ls-col{border:1px solid var(--border-subtle,#e5e7eb);border-radius:var(--radius-12,12px);padding:15px;display:flex;flex-direction:column;gap:11px;min-width:0}
        .ls-col-title{margin:0;font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--text-secondary,#6b7280)}
        .ls-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}
        .ls-room{display:flex;flex-direction:column;align-items:flex-start;gap:9px}
        .ls-room strong{font-size:16px;line-height:1.3}
        .ls-pill{display:inline-flex;align-items:center;gap:6px;border-radius:999px;padding:3px 11px;font-size:12px;font-weight:600;width:max-content}
        .ls-pill::before{content:"";width:8px;height:8px;border-radius:50%;background:currentColor}
        .ls-pill.free{background:#dcfce7;color:#166534}
        .ls-pill.busy{background:#fee2e2;color:#991b1b}
        .ls-rows{display:flex;flex-direction:column;gap:9px;width:100%;margin:0}
        .ls-row{display:flex;flex-direction:column;gap:1px;padding-top:9px;border-top:1px solid var(--border-subtle,#e5e7eb)}
        .ls-row dt{font-size:11px;color:var(--text-secondary,#6b7280)}
        .ls-row dd{margin:0;font-size:13px;line-height:1.45}
        .ls-muted{color:var(--text-secondary,#6b7280);font-size:12px}
        .ls-stat{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
        .ls-stat b{font-size:32px;line-height:1;font-weight:700}
        .ls-stat span{font-size:13px;color:var(--text-secondary,#6b7280)}
        .ls-chips{display:flex;flex-wrap:wrap;gap:6px}
        .ls-chip{border-radius:999px;padding:3px 10px;font-size:11px;background:#fee2e2;color:#991b1b}
        .ls-chip.low{background:#fef3c7;color:#92400e}
        .ls-links{display:flex;flex-direction:column;gap:8px;margin-top:auto}
        .ls-links a{display:block;text-align:center;padding:8px 12px;border:1px solid var(--border-subtle,#d1d5db);border-radius:var(--radius-8,8px);font-size:12px;white-space:nowrap;font-weight:500;text-decoration:none;color:inherit}
        .ls-links a:hover{background:var(--surface-muted,#f3f4f6)}
        @media (max-width:820px){.ls-body{grid-template-columns:1fr}.ls-card{padding:14px}}`;
        document.head.appendChild(st);
    }

    function roomHTML(r) {
        const busy = r.state === 'in_use', c = r.current, n = r.next;
        const now = busy
            ? `${esc(c.class_name ? 'Lớp ' + c.class_name : 'Sinh hoạt/dạy nhóm')}${c.lesson_name ? ' · ' + esc(c.lesson_name) : ''}<br><span class="ls-muted">${esc(c.teacher)}${c.subject_group ? ' · Tổ ' + esc(c.subject_group) : ''} · ${esc(c.start)}–${esc(c.end)} (trống từ ${esc(c.end)})</span>`
            : 'Hiện không có lớp nào sử dụng phòng.';
        const next = n ? `${dm(n.usage_date)} ${esc(n.start)}–${esc(n.end)}${n.class_name ? ' · ' + esc(n.class_name) : ''}` : 'Chưa có buổi nào tiếp theo.';
        return `<div class="ls-room"><strong>${esc(r.name)}${r.capacity ? ' · ' + r.capacity + ' chỗ' : ''}</strong>
            <span class="ls-pill ${busy ? 'busy' : 'free'}">${busy ? 'Đang học' : 'Đang trống'}</span>
            <dl class="ls-rows"><div class="ls-row"><dt>Hiện tại</dt><dd>${now}</dd></div>
            <div class="ls-row"><dt>Buổi tiếp theo</dt><dd>${next}</dd></div></dl></div>`;
    }

    function render(d) {
        const out = d.equipment.filter((e) => e.available <= 0), low = d.equipment.filter((e) => e.available > 0 && e.total > 0 && e.available / e.total <= 0.25);
        const chips = out.map((e) => `<span class="ls-chip">${esc(e.name)} · hết</span>`).concat(low.map((e) => `<span class="ls-chip low">${esc(e.name)} · còn ${e.available}/${e.total}</span>`)).join('');
        root.innerHTML = `<section class="ls-card" aria-label="Trạng thái phòng và thiết bị trực tiếp">
            <div class="ls-head"><h2>Trạng thái trực tiếp</h2><span class="ls-time" aria-live="polite">Cập nhật ${esc(d.now.time)} · ${dm(d.now.date)}</span></div>
            <div class="ls-body">
                <div class="ls-col"><h3 class="ls-col-title">Phòng STEM</h3>
                    <div class="ls-grid">${d.rooms.map(roomHTML).join('') || '<p class="ls-muted">Chưa có phòng hoạt động.</p>'}</div></div>
                <div class="ls-col"><h3 class="ls-col-title">Thiết bị</h3>
                    <div class="ls-stat"><b>${d.summary.in_stock}/${d.summary.types}</b><span>loại còn hàng${d.summary.out_of_stock ? ` · ${d.summary.out_of_stock} loại đã hết` : ''}</span></div>
                    ${chips ? `<div class="ls-chips">${chips}</div>` : '<span class="ls-muted">Tất cả thiết bị đều còn đủ hàng.</span>'}
                    <div class="ls-links"><a href="${equipHref}">Xem kho &amp; mượn thiết bị</a><a href="${scheduleHref}">Xem lịch phòng${role === 'teacher' ? ' &amp; đặt phòng' : ''}</a></div></div>
            </div></section>`;
    }

    async function refresh() {
        try {
            const res = await fetch('/api/bookings/status', { credentials: 'same-origin' });
            const d = await res.json();
            if (!res.ok || !d.success) throw new Error(d.message || 'error');
            render(d);
        } catch (e) {
            if (!root.firstChild) root.innerHTML = '<p class="ls-muted">Không tải được trạng thái phòng. Sẽ thử lại sau.</p>';
        }
    }
    root.innerHTML = '<p class="ls-muted">Đang tải trạng thái phòng…</p>';
    // app-shell dựng lại #app-shell nên đợi khung vẽ xong rồi mới nạp
    refresh();
    setInterval(() => { if (!document.hidden) refresh(); }, 30000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
})();
