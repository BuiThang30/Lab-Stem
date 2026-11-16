/* ===== admin_handoffs.js — trang "Bàn giao & nhận trả" (danh sách) ===== */
(function () {
    'use strict';
    const { esc, fmtDate, api } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);

    const TABS = ['pending', 'borrowing', 'history'];
    const initialTab = new URLSearchParams(location.search).get('tab');
    const state = { tab: TABS.includes(initialTab) ? initialTab : 'pending', type: 'all', q: '', page: 1 };
    let seq = 0; // bỏ qua kết quả trả về chậm của lần gọi cũ

    const pad = (n) => String(n).padStart(2, '0');
    // 'YYYY-MM-DD HH:MM:SS' (UTC của SQLite) -> 'DD/MM' giờ máy người dùng
    const dm = (str) => {
        if (!str) return '';
        const t = new Date(String(str).replace(' ', 'T') + 'Z');
        return isNaN(t) ? '' : `${pad(t.getDate())}/${pad(t.getMonth() + 1)}`;
    };

    const STATUS = {
        waiting:   ['Chờ nhận',     'badge-success'],
        borrowing: ['Đang mượn',    'badge-neutral'],
        overdue:   ['Quá hạn',      'badge-error'],
        in_use:    ['Đang sử dụng', 'badge-success'],
        returned:  ['Đã trả',       'badge-success'],
        finished:  ['Hoàn tất',     'badge-success']
    };
    const badge = (s) => { const [t, c] = STATUS[s] || [s, 'badge-neutral']; return `<span class="${c}">${esc(t)}</span>`; };

    const who = (r) => r.role === 'student' ? (r.class_name || 'Học sinh') : r.role === 'teacher' ? 'Giáo viên' : 'Quản trị viên';
    const EVENT = { pending: 'Đã duyệt', borrowing: 'Đã nhận', history: 'Đã trả' };
    const dueText = (r) => {
        if (r.type === 'room') return `${fmtDate(r.due_date).slice(0, 5)} · ${r.due_time}`;
        // Lịch sử: hiện ngày thực nhận lại; còn lại: ngày hẹn nhận lại (kèm số ngày quá hạn nếu có)
        if (state.tab === 'history' && r.returned_on) return `${fmtDate(r.returned_on)} (thực nhận)`;
        return fmtDate(r.due_date) + (r.late_days > 0 ? ` · quá ${r.late_days} ngày` : '');
    };

    const action = (r, first) => {
        const href = `/admin/handoff-detail?type=${r.type}&id=${r.id}`;
        if (state.tab === 'pending') {
            return `<a class="${first ? 'btn-primary' : 'btn-secondary'} ho-action" href="${href}">Bàn giao</a>`;
        }
        if (state.tab === 'borrowing') {
            return `<a class="btn-secondary ho-action" href="${href}">${r.type === 'room' ? 'Nhận trả phòng' : 'Nhận trả'}</a>`;
        }
        return `<a class="btn-secondary ho-action" href="${href}">Xem phiếu</a>`;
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
        $('tab-pending').textContent = `Chờ bàn giao (${res.counts.pending})`;
        $('tab-borrowing').textContent = `Đang mượn (${res.counts.borrowing})`;

        const rows = res.data;
        if (!rows.length) {
            $('ho-body').innerHTML = `<div class="req-empty">${
                state.q ? 'Không có phiếu nào khớp từ khóa.' :
                state.tab === 'pending' ? 'Không có phiếu nào chờ bàn giao.' :
                state.tab === 'borrowing' ? 'Không có phiếu nào đang mượn.' : 'Chưa có phiếu nào hoàn tất.'
            }</div>`;
            $('list-meta').textContent = '';
            renderPager(1, 1);
            return;
        }

        $('ho-body').innerHTML = rows.map((r, i) => {
            const when = dm(r.event_at);
            return `
            <div class="req-row">
                <div class="req-cell">
                    <span class="ho-name">${esc(r.code)} · ${esc(r.full_name)}</span>
                    <span class="req-sub">${esc(who(r))}${when ? ` · ${EVENT[state.tab]} ${when}` : ''}</span>
                </div>
                <div class="req-cell ho-cell-text">${esc(r.content)}</div>
                <div class="req-cell ho-cell-text">${esc(dueText(r))}</div>
                <div class="req-cell">${badge(r.status)}</div>
                <div class="req-cell">${action(r, state.page === 1 && i === 0)}</div>
            </div>`;
        }).join('');

        const noun = state.tab === 'history' ? 'đã hoàn tất' : 'đang xử lý';
        $('list-meta').textContent = `Hiển thị ${rows.length} trong ${res.total} phiếu ${noun}`;
        renderPager(res.page, res.pages);
    };

    async function load() {
        const my = ++seq;
        const qs = new URLSearchParams({ tab: state.tab, type: state.type, q: state.q, page: state.page });
        const { ok, data } = await api('/api/handoffs?' + qs);
        if (my !== seq) return;
        if (!ok || !data.success) {
            $('ho-body').innerHTML = '<div class="req-empty">Không tải được danh sách. Vui lòng thử lại.</div>';
            return;
        }
        state.page = data.page;
        render(data);
    }

    const syncTabs = () => document.querySelectorAll('.tab').forEach(t => {
        const on = t.dataset.tab === state.tab;
        t.classList.toggle('active', on);
        t.setAttribute('aria-selected', on);
    });

    /* ---------- Sự kiện ---------- */
    document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => {
        state.tab = b.dataset.tab; state.page = 1; syncTabs(); load();
    }));

    document.querySelectorAll('.chip').forEach(b => b.addEventListener('click', () => {
        document.querySelectorAll('.chip').forEach(t => t.classList.toggle('active', t === b));
        state.type = b.dataset.type; state.page = 1; load();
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

    // Nút "Về đầu trang"
    const toTop = $('to-top');
    window.addEventListener('scroll', () => toTop.classList.toggle('show', window.scrollY > 300), { passive: true });
    toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

    syncTabs();
    load();
    // Quay lại tab thì làm mới (vd. sau khi bàn giao xong ở trang chi tiết)
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
})();
