/* ===== admin_reports.js — trang "Báo cáo vận hành" (danh sách) =====
   Tab "Vận hành kho": danh sách báo cáo kiểm kê / bảo dưỡng / nhập kho.
   Tab "Sổ đầu bài": nhật ký các buổi dùng phòng đã kết thúc.
   Chip tháng quyết định kỳ của 3 thẻ số liệu (và của sổ đầu bài). */
(function () {
    'use strict';
    const { esc, fmtDate, fmtRange, api, ICON_CHECK } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);

    const TYPE = window.ReportUtil ? window.ReportUtil.TYPE : { inventory: 'Kiểm kê', maintenance: 'Bảo dưỡng', stock_in: 'Nhập kho' };
    const pad = (n) => String(n).padStart(2, '0');
    const pad2 = (n) => String(Math.max(0, Number(n) || 0)).padStart(2, '0');

    /* 12 tháng gần nhất, tháng hiện tại đứng đầu */
    const months = [];
    const now = new Date();
    for (let i = 0; i < 12; i++) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        months.push({ value: `${d.getFullYear()}-${pad(d.getMonth() + 1)}`, label: `Tháng ${pad(d.getMonth() + 1)}/${d.getFullYear()}` });
    }
    const monthLabel = (v) => (months.find((m) => m.value === v) || months[0]).label;

    const params = new URLSearchParams(location.search);
    const state = {
        tab: params.get('tab') === 'logbook' ? 'logbook' : 'ops',
        month: months[0].value, type: 'all', q: '', page: 1
    };
    let seq = 0;

    /* ---------- Cột bảng theo tab ---------- */
    const HEAD = {
        ops: ['Báo cáo', 'Loại', 'Kỳ báo cáo', 'Trạng thái', 'Thao tác'],
        logbook: ['Buổi sử dụng', 'Giáo viên', 'Nội dung', 'Trạng thái', 'Thao tác']
    };

    const reportRow = (r) => {
        const draft = r.status === 'draft';
        return `
        <div class="req-row">
            <div class="req-cell">
                <span class="rp-name">${esc(r.code)} · ${esc(r.name)}</span>
                <span class="req-sub">${esc([r.author, fmtDate(r.created_on)].filter(Boolean).join(' · '))}</span>
            </div>
            <div class="req-cell rp-cell-text">${esc(TYPE[r.type] || r.type)}</div>
            <div class="req-cell rp-cell-text">${esc(fmtRange(r.period_from, r.period_to))}</div>
            <div class="req-cell">${draft ? '<span class="badge-warning">Bản nháp</span>' : '<span class="badge-success">Đã hoàn tất</span>'}${r.sent_count ? ` <span class="badge-neutral" title="Gửi lần gần nhất ngày ${esc(r.sent_on || '')}">Đã gửi cấp trên</span>` : ''}</div>
            <div class="req-cell">
                ${draft
                    ? `<a class="btn-secondary as-link rp-action" href="/admin/report-new?id=${r.id}">Tiếp tục</a>`
                    : `<a class="btn-secondary as-link rp-action" href="/admin/report-preview?id=${r.id}">Xem báo cáo</a>`}
            </div>
        </div>`;
    };

    const LOG_STATE = {
        returned: '<span class="badge-success">Đã nhận trả</span>',
        unreturned: '<span class="badge-warning">Chưa nhận trả</span>',
        none: '<span class="badge-neutral">Chưa bàn giao</span>'
    };
    const logRow = (r) => `
        <div class="req-row">
            <div class="req-cell">
                <span class="rp-name">${esc(fmtDate(r.date))} · ${esc(r.start)}–${esc(r.end)}</span>
                <span class="req-sub">${esc(r.room)}</span>
            </div>
            <div class="req-cell">
                <span class="rp-cell-text">${esc(r.teacher)}</span>
                ${r.class_name ? `<span class="req-sub">${esc(r.class_name)}</span>` : ''}
            </div>
            <div class="req-cell rp-cell-text">${esc(r.title)}</div>
            <div class="req-cell">${LOG_STATE[r.state] || ''}</div>
            <div class="req-cell"><a class="btn-secondary as-link rp-action" href="/admin/handoff-detail?type=room&id=${r.id}">Xem phiếu</a></div>
        </div>`;

    const renderPager = (page, pages) => {
        const nav = $('pager');
        if (pages <= 1) { nav.hidden = true; nav.innerHTML = ''; return; }
        nav.hidden = false;
        let html = `<button type="button" class="pager-btn" data-page="${page - 1}"${page <= 1 ? ' disabled' : ''}>Trước</button>`;
        for (let p = 1; p <= pages; p++) {
            html += `<button type="button" class="pager-page${p === page ? ' active' : ''}" data-page="${p}"${p === page ? ' aria-current="page"' : ''}>${p}</button>`;
        }
        html += `<button type="button" class="pager-btn" data-page="${page + 1}"${page >= pages ? ' disabled' : ''}>Tiếp</button>`;
        nav.innerHTML = html;
    };

    const renderStats = (s) => {
        $('s-loans').textContent = pad2(s.loans_done);
        $('s-loans-sub').textContent = `Trong ${monthLabel(state.month).toLowerCase()}`;
        $('s-rooms').textContent = pad2(s.room_uses);
        $('s-issues').textContent = pad2(s.incidents_resolved);
        $('s-issues-sub').textContent = `Còn ${s.incidents_open} sự cố đang mở`;
    };

    const EMPTY = {
        ops: 'Chưa có báo cáo nào. Chọn "Lập báo cáo" để tạo báo cáo đầu tiên.',
        logbook: 'Chưa có buổi sử dụng phòng nào kết thúc trong tháng này.'
    };

    const render = (res) => {
        renderStats(res.stats);
        $('rp-head').innerHTML = HEAD[state.tab].map((h) => `<span>${esc(h)}</span>`).join('');
        const rows = res.data;
        if (!rows.length) {
            $('rp-body').innerHTML = `<div class="req-empty">${state.q ? 'Không có kết quả nào khớp từ khóa.' : (state.tab === 'ops' && state.type !== 'all' ? 'Chưa có báo cáo nào thuộc loại này.' : EMPTY[state.tab])}</div>`;
            $('list-meta').textContent = '';
            renderPager(1, 1);
            return;
        }
        $('rp-body').innerHTML = rows.map(state.tab === 'ops' ? reportRow : logRow).join('');
        $('list-meta').textContent = `Hiển thị ${rows.length} trong ${res.total} ${state.tab === 'ops' ? 'báo cáo' : 'buổi sử dụng'}`;
        renderPager(res.page, res.pages);
    };

    async function load() {
        const my = ++seq;
        const qs = new URLSearchParams({ q: state.q, month: state.month, page: state.page });
        if (state.tab === 'ops') qs.set('type', state.type);
        const { ok, data } = await api(`/api/reports${state.tab === 'logbook' ? '/logbook' : ''}?${qs}`);
        if (my !== seq) return;
        if (!ok || !data.success) {
            $('rp-body').innerHTML = '<div class="req-empty">Không tải được dữ liệu. Vui lòng thử lại.</div>';
            return;
        }
        state.page = data.page;
        render(data);
    }

    const syncTabs = () => {
        document.querySelectorAll('.tab').forEach((t) => {
            const on = t.dataset.tab === state.tab;
            t.classList.toggle('active', on);
            t.setAttribute('aria-selected', on ? 'true' : 'false');
        });
        $('chip-type').hidden = state.tab !== 'ops';
        $('search').placeholder = state.tab === 'ops' ? 'Tìm mã hoặc tên báo cáo…' : 'Tìm phòng, giáo viên hoặc nội dung…';
        $('search').setAttribute('aria-label', $('search').placeholder.replace('…', ''));
    };

    /* ---------- Sự kiện ---------- */
    $('f-month').innerHTML = months.map((m) => `<option value="${m.value}">${m.label}</option>`).join('');
    $('f-month').addEventListener('change', (e) => { state.month = e.target.value; state.page = 1; load(); });
    $('f-type').addEventListener('change', (e) => {
        state.type = e.target.value; state.page = 1;
        $('chip-type').classList.toggle('active', state.type !== 'all');
        load();
    });

    document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
        if (state.tab === b.dataset.tab) return;
        state.tab = b.dataset.tab; state.page = 1; state.q = ''; $('search').value = '';
        syncTabs(); load();
    }));

    let timer;
    $('search').addEventListener('input', (e) => {
        clearTimeout(timer);
        timer = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; load(); }, 250);
    });

    $('pager').addEventListener('click', (e) => {
        const b = e.target.closest('[data-page]');
        if (!b || b.disabled) return;
        state.page = Number(b.dataset.page);
        load();
    });

    const toTop = $('to-top');
    window.addEventListener('scroll', () => toTop.classList.toggle('show', window.scrollY > 300), { passive: true });
    toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

    // Vừa lưu nháp từ form lập báo cáo
    const saved = (params.get('saved') || '').slice(0, 20);
    if (saved) {
        $('rp-banner').innerHTML = `<div class="alert alert-success">${ICON_CHECK}<div class="alert-title">Đã lưu bản nháp ${esc(saved)}.</div></div>`;
        history.replaceState(null, '', location.pathname + (state.tab === 'logbook' ? '?tab=logbook' : ''));
    }

    syncTabs();
    load();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
})();
