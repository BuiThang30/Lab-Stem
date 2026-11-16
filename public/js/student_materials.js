/* ===== student_materials.js — Thư viện tài liệu (học sinh) =====
 * GET /api/materials · server đã lọc: tài liệu công khai + tài liệu buổi học của lớp mình. */
(function () {
    'use strict';
    const T = window.Teacher, { $, esc, fmtDate } = T;
    const ICON = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/></svg>';
    let filter = 'all', format = '', page = 1, docs = [], revision = 0, timer;

    const summary = m => m.description
        || (m.booking_id ? `Tài liệu cho lớp ${m.class_name || ''} · ${m.lesson_name || 'Buổi học STEM'}.` : 'Tài liệu công khai trong trường.');
    const card = m => `
        <article class="card student-doc">
            <div class="teacher-inline teacher-file-icon">${ICON}<span class="teacher-badge format">${esc(m.format)}</span></div>
            <h3>${esc(m.title)}</h3>
            <small>${esc(m.author_name)} · Cập nhật ${fmtDate(m.created_at)}</small>
            <p>${esc(summary(m))}</p>
            ${m.url ? `<a class="btn-secondary" href="/student/material-detail?id=${m.id}">Mở tài liệu</a>` : `<a class="btn-secondary" href="/api/materials/${m.id}/download">Tải xuống</a>`}
        </article>`;

    async function load(append = false) {
        const current = ++revision;
        const result = await T.request('/api/materials?' + new URLSearchParams({ filter, page, q: $('material-search').value.trim(), format }));
        if (current !== revision) return;
        docs = append ? docs.concat(result.data) : result.data;
        $('materials-list').innerHTML = docs.map(card).join('')
            || T.empty(filter === 'saved' ? 'Bạn chưa lưu tài liệu nào.' : 'Chưa có tài liệu phù hợp.');
        $('material-count').textContent = `${result.total} tài liệu · Mới nhất trước`;
        const more = docs.length < result.total;
        $('materials-more').hidden = !more;
        $('material-end').hidden = more || !docs.length;
    }
    const refresh = () => { page = 1; T.load(() => load()); };
    const pressGroup = (selector, attr, onPick) => document.querySelectorAll(selector).forEach(b => b.addEventListener('click', () => {
        onPick(b.dataset[attr]);
        document.querySelectorAll(selector).forEach(x => x.setAttribute('aria-pressed', String(x === b)));
        refresh();
    }));
    pressGroup('#shell-content [data-filter]', 'filter', v => { filter = v; });
    pressGroup('#shell-content [data-format]', 'format', v => { format = v; });
    $('material-search').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(refresh, 250); });
    $('materials-more').addEventListener('click', async () => {
        $('materials-more').disabled = true; page++;
        try { await load(true); } catch (e) { page--; T.message(e.message, true); } finally { $('materials-more').disabled = false; }
    });
    T.load(() => load());
})();
