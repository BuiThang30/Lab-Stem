/* ===== news_view.js — Tin tức (học sinh / giáo viên chỉ đọc) ===== */
(function () {
    'use strict';
    const T = window.Teacher, { $, esc } = T;
    let category = '', page = 1, items = [], revision = 0, timer;
    const LONG = 400; // nội dung dài hơn mức này thì thu gọn, bấm "Đọc tiếp" để mở

    function newsHTML(n) {
        const long = n.body.length > LONG;
        return `<article class="card${n.pinned ? ' forum-pinned' : ''}" data-news="${n.id}">
            ${n.pinned ? '<span class="forum-pin-badge">📌 Tin được ghim</span>' : ''}
            <div class="teacher-inline"><span class="teacher-badge format">${esc(n.category)}</span><small>${T.fmtDateTime(n.created_at)} · ${esc(n.author_name)}</small></div>
            <h2>${esc(n.title)}</h2>
            ${n.summary ? `<p><strong>${esc(n.summary)}</strong></p>` : ''}
            <p class="teacher-post-body" data-body>${esc(long ? n.body.slice(0, LONG).trimEnd() + '…' : n.body)}</p>
            ${n.link_url ? `<a class="forum-attachment forum-link" href="${esc(n.link_url)}" target="_blank" rel="noopener noreferrer nofollow">Liên kết: ${esc(n.link_url)}</a>` : ''}
            ${long ? '<div class="teacher-actions"><button type="button" class="btn-secondary" data-toggle aria-expanded="false">Đọc tiếp</button></div>' : ''}
        </article>`;
    }

    async function load(append = false) {
        const current = ++revision;
        const r = await T.request('/api/news?' + new URLSearchParams({ page, q: $('news-search').value, category }));
        if (current !== revision) return;
        items = append ? items.concat(r.data) : r.data;
        $('news-list').innerHTML = items.map(newsHTML).join('') || T.empty('Chưa có tin tức phù hợp.');
        $('news-count').textContent = `${r.total} tin · Mới nhất trước`;
        $('news-more').hidden = items.length >= r.total;
        $('news-cats').innerHTML = ['', ...r.categories].map(c =>
            `<button type="button" class="teacher-chip" data-cat="${esc(c)}" aria-pressed="${String(c === category)}">${c ? esc(c) : 'Tất cả'}</button>`).join('');
    }
    const refresh = () => { page = 1; T.load(() => load()); };

    $('news-cats').addEventListener('click', e => {
        const b = e.target.closest('[data-cat]'); if (!b) return;
        category = b.dataset.cat; refresh();
    });
    $('news-search').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(refresh, 250); });
    $('news-more').addEventListener('click', async () => {
        $('news-more').disabled = true; page++;
        try { await load(true); } catch (e) { page--; T.message(e.message, true); } finally { $('news-more').disabled = false; }
    });
    $('news-list').addEventListener('click', e => {
        const b = e.target.closest('[data-toggle]'); if (!b) return;
        const card = b.closest('[data-news]'), n = items.find(x => x.id === Number(card.dataset.news));
        const open = b.getAttribute('aria-expanded') !== 'true';
        card.querySelector('[data-body]').textContent = open || n.body.length <= LONG ? n.body : n.body.slice(0, LONG).trimEnd() + '…';
        b.setAttribute('aria-expanded', String(open)); b.textContent = open ? 'Thu gọn' : 'Đọc tiếp';
    });
    T.load(() => load());
})();
