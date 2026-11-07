/* ===== admin_issues.js — trang "Sự cố & bảo dưỡng" =====
   Nguồn: sự cố thiết bị (SC) · sự cố phòng (SP) · bảo dưỡng định kỳ (BD).
   Xử lý dùng Dialogs.incidentProcess; chỉ đưa thiết bị hỏng trở lại kho khi chọn "Đã xử lý". */
(function () {
    'use strict';
    const { esc, fmtDate, api, ICON_CHECK } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);

    const FILTERS = ['open', 'new', 'processing', 'resolved', 'all'];
    const params = new URLSearchParams(location.search);
    const q0 = (params.get('q') || '').trim();
    // Vào từ "Xem sự cố liên quan" (có ?q=) thì xem cả sự cố đã giải quyết
    const state = {
        filter: FILTERS.includes(params.get('filter')) ? params.get('filter') : (q0 ? 'all' : 'open'),
        q: q0, page: 1
    };
    let seq = 0;
    let banner = '';
    let byKey = new Map();

    const dm = (d) => { const f = fmtDate(d); return f ? f.slice(0, 5) : ''; };
    const END = (t) => (/[.!?…]$/.test(t) ? t : t + '.');

    const BADGE = {
        new: ['Sự cố mới', 'badge-error'],
        processing: ['Đang xử lý', 'badge-warning'],
        resolved: ['Đã giải quyết', 'badge-success']
    };

    const description = (i) => {
        let t;
        if (i.status === 'resolved') {
            t = `Đã giải quyết ${dm(i.resolved_on)}${i.result ? ' · ' + END(i.result) : '.'}`;
        } else if (i.status === 'processing') {
            t = `Đã tiếp nhận · ${END(i.result || 'Đang xử lý')}`;
        } else if (i.kind === 'maintenance') {
            t = `Đến hạn bảo dưỡng ngày ${fmtDate(i.due_date)}.`;
        } else {
            t = `${i.reporter || 'Quản trị viên'} báo ngày ${dm(i.reported_on)} · ${END(i.note || 'Chưa có ghi chú')}`;
        }
        if (i.next_check && i.status !== 'resolved') t += ` Kiểm tra lại ${fmtDate(i.next_check)}.`;
        return t;
    };

    const card = (i) => {
        const [label, cls] = BADGE[i.status] || [i.status, 'badge-neutral'];
        const key = `${i.kind}:${i.id}`;
        const open = i.status !== 'resolved';
        return `
        <article class="iss-card">
            <div class="iss-inner">
                <span class="${cls}">${esc(label)}</span>
                <h2 class="iss-title">${esc(i.title)}</h2>
                <p class="iss-ref">${esc(i.ref)}</p>
                <p class="iss-text">${esc(description(i))}</p>
                ${open ? `<button type="button" class="btn-primary" data-act="${esc(key)}">${i.status === 'new' ? 'Xem &amp; tiếp nhận' : 'Cập nhật xử lý'}</button>` : ''}
            </div>
            ${open ? `<button type="button" class="btn-primary" data-act="${esc(key)}">Mở xử lý</button>` : ''}
        </article>`;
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

    const syncChips = () => document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c.dataset.filter === state.filter));

    const render = (res) => {
        $('chip-open').textContent = `Đang mở (${res.counts.open})`;
        $('iss-banner').innerHTML = banner ? `<div class="alert alert-success">${ICON_CHECK}<div class="alert-title">${esc(banner)}</div></div>` : '';

        byKey = new Map(res.data.map((i) => [`${i.kind}:${i.id}`, i]));
        if (!res.data.length) {
            $('iss-list').innerHTML = `<div class="card"><p class="req-empty">${
                state.q ? 'Không có sự cố nào khớp từ khóa.' :
                state.filter === 'resolved' ? 'Chưa có sự cố nào được giải quyết.' : 'Không có sự cố nào đang chờ xử lý.'
            }</p></div>`;
            $('list-meta').textContent = '';
            renderPager(1, 1);
            return;
        }
        $('iss-list').innerHTML = res.data.map(card).join('');
        $('list-meta').textContent = `Hiển thị ${res.data.length} trong ${res.total} sự cố`;
        renderPager(res.page, res.pages);
    };

    async function load() {
        const my = ++seq;
        const qs = new URLSearchParams({ filter: state.filter, q: state.q, page: state.page });
        const { ok, data } = await api('/api/issues?' + qs);
        if (my !== seq) return;
        if (!ok || !data.success) {
            $('iss-list').innerHTML = '<div class="card"><p class="req-empty">Không tải được danh sách. Vui lòng thử lại.</p></div>';
            return;
        }
        state.page = data.page;
        render(data);
    }

    /* ---------- Xử lý ---------- */
    function openProcess(item) {
        if (!window.Dialogs) return;
        const stock = !!item.stock;
        window.Dialogs.incidentProcess({
            code: item.code,
            equipmentName: item.subject,
            status: item.status === 'new' ? 'processing' : item.status,
            showStopped: stock,
            stoppedCount: stock ? item.quantity : 0,   // chưa giải quyết: toàn bộ số hỏng vẫn ngừng cho mượn
            maxStopped: stock ? item.quantity : 0,
            result: item.result,
            nextCheck: item.next_check,
            onSubmit: async (v) => {
                const body = { status: v.status, result: v.result, next_check: v.next_check || '' };
                if (stock && v.stopped_count !== undefined && v.stopped_count !== '') body.stopped_count = Number(v.stopped_count);
                const { ok, data } = await api(`/api/issues/${item.kind}/${item.id}`, 'PUT', body);
                if (!ok) throw new Error(data.message || 'Không lưu được xử lý. Vui lòng thử lại.');
                banner = v.status === 'resolved' ? `Đã giải quyết ${item.code}.`
                       : item.status === 'new' ? `Đã tiếp nhận ${item.code}.` : `Đã cập nhật xử lý ${item.code}.`;
                await load();
            }
        });
    }

    /* ---------- Sự kiện ---------- */
    document.querySelectorAll('.chip').forEach((b) => b.addEventListener('click', () => {
        state.filter = b.dataset.filter; state.page = 1; banner = ''; syncChips(); load();
    }));

    let timer;
    $('search').value = state.q;
    $('search').addEventListener('input', (e) => {
        clearTimeout(timer);
        timer = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; load(); }, 250);
    });

    $('iss-list').addEventListener('click', (e) => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const item = byKey.get(b.dataset.act);
        if (item) openProcess(item);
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

    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });

    syncChips();
    load();
})();
