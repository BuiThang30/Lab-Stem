/* ===== admin_requests.js — trang "Yêu cầu chờ duyệt" (danh sách) ===== */
(function () {
    'use strict';
    const { esc, fmtDate, fmtRange, hm, personLine, badge, api } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);

    const initialType = new URLSearchParams(location.search).get('type');
    const state = { tab: 'pending', type: ['equipment', 'room'].includes(initialType) ? initialType : 'all', q: '' };
    let seq = 0; // bỏ qua kết quả trả về chậm của lần gọi cũ

    const timeText = (r) => r.type === 'room'
        ? `${fmtDate(r.date_from)} · ${hm(r.start_time)} – ${hm(r.end_time)}`
        : fmtRange(r.date_from, r.date_to);

    const render = (rows, pendingCount) => {
        $('tab-pending').textContent = `Chờ duyệt (${pendingCount})`;
        $('list-meta').textContent = state.tab === 'pending'
            ? `${rows.length} yêu cầu đang chờ · Cũ nhất trước`
            : `${rows.length} yêu cầu đã xử lý · Mới nhất trước`;

        if (!rows.length) {
            $('req-body').innerHTML = `<div class="req-empty">${
                state.q ? 'Không có yêu cầu nào khớp từ khóa.' :
                state.tab === 'pending' ? 'Không còn yêu cầu nào chờ duyệt.' : 'Chưa có yêu cầu nào được xử lý.'
            }</div>`;
            return;
        }

        $('req-body').innerHTML = rows.map(r => `
            <div class="req-row">
                <div class="req-cell">
                    <span class="req-name">${esc(r.full_name)}</span>
                    <span class="req-sub">${esc(personLine(r))}</span>
                </div>
                <div class="req-cell">${esc(r.code)} · ${esc(r.content)}</div>
                <div class="req-cell">${esc(timeText(r))}</div>
                <div class="req-cell">${badge(r.status)}</div>
                <div class="req-cell">
                    <a class="btn-secondary req-view" href="/admin/request-detail?type=${r.type}&id=${r.id}">Xem yêu cầu</a>
                </div>
            </div>`).join('');
    };

    async function load() {
        const my = ++seq;
        const qs = new URLSearchParams({ tab: state.tab, type: state.type, q: state.q });
        const { ok, data } = await api('/api/requests?' + qs);
        if (my !== seq) return;
        if (!ok || !data.success) {
            $('req-body').innerHTML = '<div class="req-empty">Không tải được danh sách. Vui lòng thử lại.</div>';
            return;
        }
        render(data.data, data.pendingCount);
    }

    /* ---------- Sự kiện ---------- */
    document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => {
        document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === b));
        state.tab = b.dataset.tab;
        load();
    }));

    document.querySelectorAll('.chip').forEach(b => b.addEventListener('click', () => {
        document.querySelectorAll('.chip').forEach(t => t.classList.toggle('active', t === b));
        state.type = b.dataset.type;
        load();
    }));

    let timer;
    $('search').addEventListener('input', (e) => {
        clearTimeout(timer);
        timer = setTimeout(() => { state.q = e.target.value.trim(); load(); }, 250);
    });

    // Nút "Về đầu trang"
    const toTop = $('to-top');
    window.addEventListener('scroll', () => toTop.classList.toggle('show', window.scrollY > 300), { passive: true });
    toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

    // Mở từ trang khác với ?type=room thì chọn sẵn bộ lọc đó
    document.querySelectorAll('.chip').forEach(t => t.classList.toggle('active', t.dataset.type === state.type));
    load();
    // Có yêu cầu mới thì tự làm mới khi quay lại tab
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
})();
