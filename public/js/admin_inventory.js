/* ===== admin_inventory.js — trang "Kho thiết bị" (danh sách) ===== */
(function () {
    'use strict';
    const { esc, api } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);

    const FILTERS = ['all', 'available', 'borrowing', 'maintenance'];
    const initial = new URLSearchParams(location.search).get('filter');
    const state = { filter: FILTERS.includes(initial) ? initial : 'all', q: '', page: 1 };
    let seq = 0; // bỏ qua kết quả trả về chậm của lần gọi cũ

    const pad2 = (n) => String(n).padStart(2, '0');

    const stateBadge = (r) => {
        if (r.state === 'checking') return `<span class="badge-warning">${r.stopped} đang kiểm tra</span>`;
        if (r.state === 'maintenance') return `<span class="badge-warning">${r.stopped} bảo dưỡng</span>`;
        if (r.state === 'empty') return '<span class="badge-error">Hết hàng</span>';
        return '<span class="badge-success">Khả dụng</span>';
    };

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

    const render = (res) => {
        const s = res.stats;
        $('st-total').textContent = pad2(s.total);
        $('st-codes').textContent = `${s.codes} mã thiết bị trong kho`;
        $('st-available').textContent = pad2(s.available);
        $('st-borrowing').textContent = pad2(s.borrowing);
        $('st-stopped').textContent = pad2(s.stopped);

        const rows = res.data;
        if (!rows.length) {
            $('inv-body').innerHTML = `<div class="req-empty">${
                state.q || state.filter !== 'all' ? 'Không có thiết bị nào khớp bộ lọc.' : 'Kho chưa có thiết bị. Bấm "Thêm thiết bị" để bắt đầu.'
            }</div>`;
            $('list-meta').textContent = '';
            renderPager(1, 1);
            return;
        }

        $('inv-body').innerHTML = rows.map((r) => `
            <div class="req-row">
                <div class="req-cell">
                    <span class="inv-name">${esc(r.name)}</span>
                    <span class="req-sub">${esc([r.code, r.location].filter(Boolean).join(' · '))}</span>
                </div>
                <div class="req-cell inv-cell-text">${r.available} / ${r.total}</div>
                <div class="req-cell inv-cell-text">${r.borrowing}</div>
                <div class="req-cell">${stateBadge(r)}</div>
                <div class="req-cell"><a class="btn-secondary inv-action" href="/admin/inventory-detail?id=${r.id}">Chi tiết</a></div>
            </div>`).join('');

        $('list-meta').textContent = `Hiển thị ${rows.length} trong ${res.total} thiết bị`;
        renderPager(res.page, res.pages);
    };

    async function load() {
        const my = ++seq;
        const qs = new URLSearchParams({ filter: state.filter, q: state.q, page: state.page });
        const { ok, data } = await api('/api/inventory?' + qs);
        if (my !== seq) return;
        if (!ok || !data.success) {
            $('inv-body').innerHTML = '<div class="req-empty">Không tải được danh sách. Vui lòng thử lại.</div>';
            return;
        }
        state.page = data.page;
        render(data);
    }

    const syncChips = () => document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c.dataset.filter === state.filter));

    /* ---------- Sự kiện ---------- */
    document.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => {
        state.filter = b.dataset.filter; state.page = 1; syncChips(); load();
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

    // Quay lại từ trang chi tiết / thêm mới: nạp lại số liệu
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });

    syncChips();
    load();
})();
