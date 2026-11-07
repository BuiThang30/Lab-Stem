/* ===== components/back-to-top.js — nút "Về đầu trang" (hiện khi đã cuộn xuống) =====
 * Chỉ cần nạp file này vào trang; style nằm ở /css/accounts.css (.back-to-top).
 * Muốn đẩy nút lên cao hơn (vd. có thanh thao tác dính đáy) → đặt --btt-offset trên <body>.
 */
(function () {
    'use strict';
    if (document.querySelector('.back-to-top')) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'back-to-top';
    btn.hidden = true;
    btn.setAttribute('aria-label', 'Về đầu trang');
    btn.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 15 6-6 6 6"/></svg>';
    document.body.appendChild(btn);

    const update = () => { btn.hidden = window.scrollY < 240; };
    window.addEventListener('scroll', update, { passive: true });
    btn.addEventListener('click', () => {
        const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
    });
    update();
})();
