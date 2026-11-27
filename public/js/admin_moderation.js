/* ===== admin_moderation.js — trang "Kiểm duyệt diễn đàn" =====
   Tab: Cần xem xét (bài đang hiển thị còn báo cáo mở) · Đang hiển thị · Đã ẩn.
   Giữ / Ẩn / Xóa / Hiện lại đều bắt buộc có lý do (Dialogs.keepPost, hidePost, deletePost, restorePost). */
(function () {
    'use strict';
    const { esc, fmtDate, api, ICON_CHECK } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);

    const FILTERS = ['review', 'visible', 'hidden'];
    const params = new URLSearchParams(location.search);
    const state = {
        filter: FILTERS.includes(params.get('filter')) ? params.get('filter') : 'review',
        q: (params.get('q') || '').trim(), page: 1
    };
    let seq = 0;
    let banner = '';
    let byId = new Map();

    // Ghim / bỏ ghim không cần lý do nên không dùng hộp thoại
    async function togglePin(post) {
        const { ok, data } = await api(`/api/forum/${post.id}/pin`, 'PUT', { pinned: !post.pinned });
        if (!ok) { banner = ''; await load(); alert((data && data.message) || 'Không ghim được bài viết.'); return; }
        banner = post.pinned ? `Đã bỏ ghim bài viết "${post.title}".` : `Đã ghim bài viết "${post.title}" lên đầu diễn đàn.`;
        await load();
    }

    const PRESET = { keep: 'keepPost', hide: 'hidePost', delete: 'deletePost', restore: 'restorePost' };
    const DONE = {
        keep: (t) => `Đã giữ bài viết "${t}".`,
        hide: (t) => `Đã ẩn bài viết "${t}".`,
        delete: (t) => `Đã xóa bài viết "${t}".`,
        restore: (t) => `Đã hiện lại bài viết "${t}".`
    };

    const pinBtn = (p) => btn('pin', p.id, 'btn-secondary', p.pinned ? 'Bỏ ghim bài viết' : 'Ghim bài viết');
    const btn = (act, id, cls, label) => `<button type="button" class="${cls}" data-act="${act}" data-id="${id}">${label}</button>`;

    const side = (p) => {
        if (p.status === 'hidden') {
            return `
            <aside class="mod-side">
                <span class="badge-neutral">Đã ẩn</span>
                <p class="mod-side-title">Lý do ẩn: ${esc(p.mod_reason || 'Chưa ghi lý do')}</p>
                <p class="mod-side-text">Bài viết đã ẩn khỏi diễn đàn${p.moderated_on ? ' ngày ' + esc(fmtDate(p.moderated_on)) : ''}. Có thể hiện lại hoặc xóa hẳn.</p>
                ${btn('restore', p.id, 'btn-secondary', 'Hiện lại bài viết')}
                ${btn('delete', p.id, 'btn-danger', 'Xóa bài viết')}
            </aside>`;
        }
        if (p.open_reports > 0) {
            return `
            <aside class="mod-side">
                <span class="badge-warning">${p.open_reports} báo cáo</span>
                <p class="mod-side-title">Lý do: ${esc(p.reason || 'Chưa nêu lý do')}</p>
                <p class="mod-side-text">Cần đọc ngữ cảnh trước khi kết luận. Mọi thao tác xử lý đều yêu cầu lý do.</p>
                ${pinBtn(p)}
                ${btn('keep', p.id, 'btn-secondary', 'Giữ bài viết')}
                ${btn('hide', p.id, 'btn-primary', 'Ẩn bài viết')}
                ${btn('delete', p.id, 'btn-danger', 'Xóa bài viết')}
            </aside>`;
        }
        return `
        <aside class="mod-side">
            <span class="badge-success">Đang hiển thị</span>
            <p class="mod-side-title">Chưa có báo cáo nào cần xem xét</p>
            <p class="mod-side-text">Có thể ẩn hoặc xóa khi nội dung vi phạm. Mọi thao tác xử lý đều yêu cầu lý do.</p>
            ${pinBtn(p)}
            ${btn('hide', p.id, 'btn-primary', 'Ẩn bài viết')}
            ${btn('delete', p.id, 'btn-danger', 'Xóa bài viết')}
        </aside>`;
    };

    const item = (p) => {
        const when = p.open_reports > 0 && p.status === 'visible'
            ? `Báo cáo ngày ${fmtDate(p.last_report_on)}` : `Đăng ngày ${fmtDate(p.posted_on)}`;
        return `
        <article class="mod-item" data-post="${p.id}">
            <div class="mod-post">
                <div class="mod-author">
                    <div class="mod-avatar" aria-hidden="true">${esc(p.initials)}</div>
                    <div class="mod-who">
                        <p class="mod-name">${esc(p.author)}</p>
                        <p class="mod-meta">${esc([p.role, when].filter(Boolean).join(' · '))}</p>
                    </div>
                </div>
                <h2 class="mod-title">${p.pinned ? '📌 ' : ''}${esc(p.title)}</h2>
                <p class="mod-body">${esc(p.body)}</p>
                ${p.topic ? `<span class="mod-topic">${esc(p.topic)}</span>` : ''}
                ${p.link_url ? `<p class="mod-body"><a href="${esc(p.link_url)}" target="_blank" rel="noopener noreferrer nofollow">Liên kết: ${esc(p.link_url)}</a></p>` : ''}
                <div class="mod-rule"></div>
                <div class="mod-stats">
                    <span class="mod-pill">Thích · ${p.likes}</span>
                    <button type="button" class="mod-comments-btn" data-comments="${p.id}" aria-expanded="false">Bình luận · ${p.comments}</button>
                    <span class="mod-pill">Lưu bài${p.saves ? ' · ' + p.saves : ''}</span>
                </div>
                <div class="mod-comments" id="cm-${p.id}"></div>
            </div>
            ${side(p)}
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

    const syncTabs = () => document.querySelectorAll('.tab').forEach((t) => {
        const on = t.dataset.filter === state.filter;
        t.classList.toggle('active', on);
        t.setAttribute('aria-selected', on ? 'true' : 'false');
    });

    const EMPTY = {
        review: 'Không có bài viết nào cần xem xét.',
        visible: 'Chưa có bài viết nào đang hiển thị.',
        hidden: 'Chưa có bài viết nào bị ẩn.'
    };

    const render = (res) => {
        $('tab-review').textContent = `Cần xem xét (${res.counts.review})`;
        $('mod-banner').innerHTML = banner ? `<div class="alert alert-success">${ICON_CHECK}<div class="alert-title">${esc(banner)}</div></div>` : '';

        byId = new Map(res.data.map((p) => [String(p.id), p]));
        if (!res.data.length) {
            $('mod-list').innerHTML = `<div class="card"><p class="req-empty">${state.q ? 'Không có bài viết nào khớp từ khóa.' : EMPTY[state.filter]}</p></div>`;
            $('list-meta').textContent = '';
            renderPager(1, 1);
            return;
        }
        $('mod-list').innerHTML = res.data.map(item).join('');
        $('list-meta').textContent = `Hiển thị ${res.data.length} trong ${res.total} bài viết`;
        renderPager(res.page, res.pages);
    };

    async function load() {
        const my = ++seq;
        const qs = new URLSearchParams({ filter: state.filter, q: state.q, page: state.page });
        const { ok, data } = await api('/api/moderation?' + qs);
        if (my !== seq) return;
        if (!ok || !data.success) {
            $('mod-list').innerHTML = '<div class="card"><p class="req-empty">Không tải được danh sách. Vui lòng thử lại.</p></div>';
            return;
        }
        state.page = data.page;
        render(data);
    }

    /* ---------- Xử lý ---------- */
    function act(name, post) {
        const open = window.Dialogs && window.Dialogs[PRESET[name]];
        if (!open) return;
        open({
            onSubmit: async (v) => {
                const { ok, data } = await api(`/api/moderation/${post.id}/${name}`, 'POST', { reason: v.reason });
                if (!ok) {
                    // Bài đã được người khác xử lý: đóng hộp thoại và nạp lại danh sách
                    if (data && (data.message || '').match(/trước đó|đang hiển thị|không còn báo cáo|không tìm thấy/i)) {
                        banner = '';
                        load();
                    }
                    throw new Error((data && data.message) || 'Không xử lý được bài viết. Vui lòng thử lại.');
                }
                banner = DONE[name](post.title);
                await load();
            }
        });
    }

    /* ---------- Bình luận (ngữ cảnh) ---------- */
    async function toggleComments(btnEl) {
        const id = btnEl.dataset.comments;
        const box = $('cm-' + id);
        if (!box) return;
        if (btnEl.getAttribute('aria-expanded') === 'true') {
            btnEl.setAttribute('aria-expanded', 'false');
            box.innerHTML = '';
            return;
        }
        btnEl.setAttribute('aria-expanded', 'true');
        box.innerHTML = '<p class="mod-comments-empty">Đang tải bình luận…</p>';
        const { ok, data } = await api(`/api/moderation/${id}/comments`);
        if (btnEl.getAttribute('aria-expanded') !== 'true') return;
        if (!ok || !data.success) { box.innerHTML = '<p class="mod-comments-empty">Không tải được bình luận.</p>'; return; }
        box.innerHTML = data.data.length
            ? data.data.map((c) => `
                <div class="mod-comment">
                    <div class="mod-comment-head"><b>${esc(c.author)}</b> · ${esc(c.role)} · ${esc(fmtDate(c.created_on))}</div>
                    <p>${esc(c.body)}</p>
                </div>`).join('')
            : '<p class="mod-comments-empty">Bài viết chưa có bình luận.</p>';
    }

    /* ---------- Sự kiện ---------- */
    document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => {
        state.filter = b.dataset.filter; state.page = 1; banner = ''; syncTabs(); load();
    }));

    let timer;
    $('search').value = state.q;
    $('search').addEventListener('input', (e) => {
        clearTimeout(timer);
        timer = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; load(); }, 250);
    });

    $('mod-list').addEventListener('click', (e) => {
        const c = e.target.closest('[data-comments]');
        if (c) { toggleComments(c); return; }
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const post = byId.get(b.dataset.id);
        if (!post) return;
        if (b.dataset.act === 'pin') { togglePin(post); return; }
        act(b.dataset.act, post);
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

    syncTabs();
    load();
})();
