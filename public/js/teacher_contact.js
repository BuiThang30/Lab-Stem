(function () {
    'use strict';
    const T = window.Teacher, { $, esc, fmtDateTime } = T;
    const API = `/api/${(document.getElementById('app-shell') || {}).dataset.role === 'student' ? 'student' : 'teacher'}/contact`;
    const managerCard = m => `<div class="teacher-manager"><strong>${esc(m.full_name)}</strong>
        <p>${m.phone ? `Điện thoại: <a href="tel:${esc(m.phone)}">${esc(m.phone)}</a>` : 'Điện thoại: chưa cập nhật'}</p>
        <p>${m.email ? `Email: <a href="mailto:${esc(m.email)}">${esc(m.email)}</a>` : 'Email: chưa cập nhật'}</p></div>`;
    const historyCard = h => `<article class="card"><span class="teacher-badge format">${esc(h.topic_label)}</span>
        <h3>${esc(h.subject)}</h3><small>${fmtDateTime(h.created_at)}</small><p>${esc(h.message)}</p>${h.reply ? `<div class="contact-reply"><strong>Phản hồi từ quản lý phòng</strong><small>${fmtDateTime(h.replied_at)}</small><p>${esc(h.reply)}</p></div>` : '<small class="contact-pending">Chưa có phản hồi</small>'}</article>`;
    async function load() {
        const r = await T.request(API);
        $('managers-list').innerHTML = r.managers.map(managerCard).join('') || T.empty('Chưa có thông tin quản lý.');
        $('contact-topic').innerHTML = Object.entries(r.topics).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('');
        $('contact-history').innerHTML = r.history.map(historyCard).join('') || T.empty('Bạn chưa gửi tin nhắn nào.');
    }
    $('contact-form').addEventListener('submit', async e => {
        e.preventDefault();
        const btn = $('contact-send');
        const body = { topic: $('contact-topic').value, subject: $('contact-subject').value.trim(), message: $('contact-message').value.trim() };
        if (!body.subject || !body.message) { T.message('Nhập đầy đủ tiêu đề và nội dung.', true); return; }
        btn.disabled = true;
        try {
            await T.request(API, 'POST', body);
            $('contact-subject').value = ''; $('contact-message').value = '';
            T.message('Đã gửi cho quản lý phòng.');
            await load();
        } catch (error) { T.message(error.message, true); } finally { btn.disabled = false; }
    });
    T.load(load);
})();
