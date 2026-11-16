/* ===== student_dashboard.js — Tổng quan học sinh (GET /api/student/dashboard) ===== */
(function () {
    'use strict';
    const T = window.Teacher, { $, esc, fmtDate } = T;
    const ICON = {
        calendar: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="2"/><path d="M8 2v4M16 2v4M3 10h18"/></svg>',
        room: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8"/></svg>',
        file: '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5"/></svg>'
    };
    const pad = n => String(n).padStart(2, '0');
    const hm = t => String(t || '').slice(0, 5);
    let data;

    // "Nguyễn An" → "An" (tên gọi là từ cuối)
    const firstName = full => String(full || '').trim().split(/\s+/).pop() || 'bạn';

    function setGreeting(user) {
        const name = firstName(user.full_name);
        $('greeting').textContent = `Chào ${name}, sẵn sàng khám phá STEM?`;
        const crumb = $('shell-crumb'); if (crumb) crumb.textContent = $('greeting').textContent;
    }
    document.addEventListener('shell:ready', e => setGreeting(e.detail.user));

    const itemsTitle = b => !b.items.length ? b.ticket_code
        : b.items[0].name + (b.items.length > 1 ? ` và ${b.items.length - 1} thiết bị khác` : '');

    function renderStats() {
        const holding = data.borrows.filter(b => b.status !== 'approved');
        const urgent = holding.filter(b => b.days_overdue > 0 || b.days_left <= 2).length;
        $('stat-borrowing').textContent = pad(holding.length);
        $('stat-borrowing-detail').textContent = urgent ? `Có ${urgent} phiếu cần trả sớm` : 'Chưa có phiếu đến hạn';
        $('stat-ready').textContent = pad(data.borrows.filter(b => b.status === 'approved').length);
        const start = T.monday(data.today), end = T.addDays(start, 6);
        const week = data.sessions.filter(s => s.usage_date >= start && s.usage_date <= end).length;
        $('stat-sessions').textContent = pad(week);
        $('stat-sessions-detail').textContent = data.user.class_name ? `Lịch của lớp ${data.user.class_name} trong tuần` : 'Chưa có thông tin lớp';
    }

    function renderSessions() {
        const list = data.sessions.slice(0, 3);
        $('upcoming-sessions').innerHTML = list.map((s, i) => `
            <article class="student-session">
                <span class="teacher-badge approved">Đã xác nhận</span>
                <h3>${esc(s.lesson_name || s.purpose || 'Buổi học STEM')}</h3>
                <div class="student-meta">${ICON.calendar}<span>${fmtDate(s.usage_date)} · ${hm(s.start_time)} – ${hm(s.end_time)}</span></div>
                <div class="student-meta">${ICON.room}<span>${esc(s.room_name)}</span></div>
                <p class="student-teacher">${esc(s.teacher_name)}${s.class_name ? ' · Lớp ' + esc(s.class_name) : ''}</p>
                <button type="button" class="btn-secondary" data-session="${i}">Xem buổi học</button>
            </article>`).join('')
            || T.empty(data.user.class_name ? 'Chưa có buổi học nào được xác nhận cho lớp của bạn.' : 'Tài khoản chưa có thông tin lớp. Liên hệ quản trị viên để cập nhật.');
    }

    function renderTodos() {
        const cards = [];
        data.borrows.forEach((b, i) => {
            if (b.status === 'approved') {
                cards.push(`<article class="student-todo"><span class="teacher-badge ready">Đã duyệt · Chờ nhận</span>
                    <h3>Phiếu ${esc(b.ticket_code)} đã sẵn sàng</h3>
                    <p>Mang xác nhận tới phòng STEM. Phiếu chỉ chuyển sang đang mượn khi quản lý bàn giao.</p>
                    <button type="button" class="btn-primary" data-borrow="${i}">Xem xác nhận nhận đồ</button></article>`);
            } else if (b.days_overdue > 0) {
                cards.push(`<article class="student-todo"><span class="teacher-badge overdue">Quá hạn ${b.days_overdue} ngày</span>
                    <h3>Trả ${esc(itemsTitle(b))} trước khi mượn tiếp</h3>
                    <button type="button" class="btn-secondary" data-borrow="${i}">Xem phiếu quá hạn</button></article>`);
            } else if (b.days_left <= 2) {
                const when = b.days_left === 0 ? 'Đến hạn hôm nay' : `Còn ${b.days_left} ngày`;
                cards.push(`<article class="student-todo"><span class="teacher-badge soon">${when}</span>
                    <h3>Trả ${esc(itemsTitle(b))} đúng hạn</h3>
                    <button type="button" class="btn-secondary" data-borrow="${i}">Xem phiếu mượn</button></article>`);
            }
        });
        $('todo-list').innerHTML = cards.join('') || `<article class="student-todo"><h3>Không có việc cần làm</h3><p>Phiếu mượn của bạn đều ổn. Hãy chuẩn bị cho buổi học tiếp theo.</p></article>`;
    }

    function renderDocs() {
        $('documents').innerHTML = data.materials.map(m => `
            <article class="card student-doc">
                <div class="teacher-inline teacher-file-icon">${ICON.file}<span class="teacher-badge format">${esc(m.format)}</span></div>
                <h3>${esc(m.title)}</h3>
                <small>${esc(m.author_name)} · Cập nhật ${fmtDate(m.created_at)}</small>
                <p>${esc(m.description || ('Tài liệu' + (m.class_name ? ' cho lớp ' + m.class_name : ' STEM') + (m.lesson_name ? ' · ' + m.lesson_name : '') + '.'))}</p>
                ${m.url ? `<a class="btn-secondary" href="/student/material-detail?id=${m.id}">Mở tài liệu</a>` : `<a class="btn-secondary" href="/api/materials/${m.id}/download">Tải xuống</a>`}
            </article>`).join('') || T.empty('Chưa có tài liệu nào được chia sẻ.');
    }

    async function load() {
        data = await T.request('/api/student/dashboard');
        setGreeting(data.user);
        $('greeting-sub').textContent = `${data.user.class_name ? 'Lớp ' + data.user.class_name + ' · ' : ''}Xem lịch học, chuẩn bị thiết bị và tiếp tục dự án của bạn.`;
        renderStats(); renderSessions(); renderTodos(); renderDocs();
    }

    $('upcoming-sessions').addEventListener('click', e => { const b = e.target.closest('[data-session]'); if (b) location.href = `/student/lesson-detail?id=${data.sessions[+b.dataset.session].id}`; });
    $('todo-list').addEventListener('click', e => { const b = e.target.closest('[data-borrow]'); if (b) location.href = `/student/borrow-detail?id=${data.borrows[+b.dataset.borrow].id}`; });
    T.load(load);
})();
