/* ===== student_lesson_detail.js — Chi tiết buổi học (học sinh) =====
 * GET /api/student/schedule/:id · chỉ buổi học đã công bố của lớp mình, kèm tài liệu của buổi học. */
(function () {
    'use strict';
    const T = window.Teacher, { $, esc, fmtDate } = T;
    const STATUS = { approved: ['Đã xác nhận', 'approved'], finished: ['Đã kết thúc', 'returned'] };
    const FORMAT_ICON = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/></svg>';
    const row = (label, value) => `<div class="loan-row"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;

    async function load() {
        const id = Number(new URLSearchParams(location.search).get('id'));
        if (!Number.isInteger(id) || id <= 0) throw new Error('Không tìm thấy buổi học. Hãy mở buổi học từ trang Lịch học.');
        const ev = (await T.request(`/api/student/schedule/${id}`)).data;
        const title = ev.lesson_name || ev.purpose || 'Buổi học STEM';
        const [label, tone] = STATUS[ev.status] || [ev.status, 'format'];

        document.title = `${title} - Chi tiết buổi học`;
        $('shell-crumb').textContent = title;
        $('lesson-title').textContent = title;
        $('lesson-subtitle').textContent = [ev.class_name && `Lớp ${ev.class_name}`, ev.teacher_name, ev.room_name].filter(Boolean).join(' · ');
        $('lesson-status').textContent = label;
        $('lesson-status').className = `teacher-badge ${tone}`;
        $('lesson-info').innerHTML = [
            row('Thời gian', `${fmtDate(ev.usage_date)} · ${ev.start} – ${ev.end}`),
            row('Giáo viên', ev.teacher_name),
            row('Lớp', ev.class_name || '—'),
            row('Địa điểm', ev.room_name)
        ].join('');
        $('lesson-content').textContent = ev.purpose || ev.lesson_name || '—';

        $('lesson-docs').innerHTML = ev.materials.map(m => `
            <article class="card student-doc">
                <div class="teacher-inline teacher-file-icon">${FORMAT_ICON}<span class="teacher-badge format">${esc(m.format)}</span></div>
                <h3>${esc(m.title)}</h3>
                <small>${esc(m.author_name)} · Cập nhật ${fmtDate(m.created_at)}</small>
                <p>${esc(m.description || `Tài liệu cho lớp ${ev.class_name || ''} · ${title}.`)}</p>
                ${m.url ? `<a class="btn-secondary" href="/student/material-detail?id=${m.id}">Mở tài liệu</a>` : `<a class="btn-secondary" href="/api/materials/${m.id}/download">Tải xuống</a>`}
            </article>`).join('') || T.empty('Giáo viên chưa đăng tài liệu cho buổi học này.');
        $('lesson-body').hidden = false;
    }
    T.load(load);
})();
