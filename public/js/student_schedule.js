/* ===== student_schedule.js — Lịch học của lớp (học sinh) =====
 * GET /api/student/schedule?week=YYYY-MM-DD · chỉ buổi học giáo viên đã công bố cho lớp của mình. */
(function () {
    'use strict';
    const T = window.Teacher, { $, esc, fmtDate } = T;

    const DAYS = ['THỨ HAI', 'THỨ BA', 'THỨ TƯ', 'THỨ NĂM', 'THỨ SÁU', 'THỨ BẢY', 'CHỦ NHẬT'];
    const DEFAULT_SLOTS = [['08:00', '08:45'], ['09:00', '09:45'], ['13:30', '14:15']];
    const STATUS = { approved: 'Đã xác nhận', finished: 'Đã kết thúc' };
    const FORMAT_ICON = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/></svg>';

    let data = null, week = '';
    const dm = d => d.slice(8, 10) + '/' + d.slice(5, 7);
    const hasWeekend = () => data.events.some(e => new Date(e.usage_date + 'T00:00:00Z').getUTCDay() === 0);

    function render() {
        const cls = data.user.class_name;
        $('sched-title').textContent = cls ? `Lịch học của lớp ${cls}` : 'Lịch học';
        $('shell-crumb').textContent = $('sched-title').textContent;
        document.title = `${$('sched-title').textContent} - Học sinh`;
        $('week-label').textContent = `Tuần ${dm(data.week_start)} – ${dm(data.week_end)}/${data.week_end.slice(0, 4)}`;
        $('week-today').hidden = data.week_start <= data.today && data.today <= data.week_end;
        $('class-chip').hidden = !cls; $('class-chip').textContent = cls ? `Lớp ${cls}` : '';
        $('export-ics').disabled = !data.events.length;

        if (!cls) {
            $('sched-table').innerHTML = `<tbody><tr><td>${T.empty('Tài khoản chưa có thông tin lớp. Liên hệ quản trị viên để cập nhật.')}</td></tr></tbody>`;
        } else {
            const days = Array.from({ length: hasWeekend() ? 7 : 6 }, (_, i) => T.addDays(data.week_start, i));
            const slots = new Map(DEFAULT_SLOTS.map(([s, e]) => [s + '|' + e, [s, e]]));
            data.events.forEach(e => slots.set(e.start + '|' + e.end, [e.start, e.end]));
            const rows = [...slots.values()].sort((a, b) => (a[0] + a[1] < b[0] + b[1] ? -1 : 1));
            const cell = (d, [s, e]) => {
                const list = data.events.filter(x => x.usage_date === d && x.start === s && x.end === e);
                return `<td class="${list.length ? '' : 'sched-empty'}">${list.map(ev => `
                    <button type="button" class="calendar-event sched-event" data-event="${ev.id}">
                        <strong>${esc(ev.lesson_name || ev.purpose)}</strong>
                        <span>${esc(ev.class_name || cls)} · ${esc(ev.teacher_name)}</span>
                        <span class="sched-time">${esc(ev.start)} – ${esc(ev.end)}</span>
                        <span class="sched-status">${esc(STATUS[ev.status] || ev.status)}</span>
                    </button>`).join('')}</td>`;
            };
            $('sched-table').innerHTML = `
                <thead><tr><th scope="col">Giờ</th>${days.map((d, i) => `<th scope="col"${d === data.today ? ' class="today" aria-current="date"' : ''}>${DAYS[i]}<br>${dm(d)}</th>`).join('')}</tr></thead>
                <tbody>${rows.map(r => `<tr><th scope="row" class="sched-hour">${r[0]}<br>${r[1]}</th>${days.map(d => cell(d, r)).join('')}</tr>`).join('')}</tbody>`;
        }
        $('sched-table').classList.toggle('with-weekend', hasWeekend());

        $('sched-docs').innerHTML = data.materials.map(m => `
            <article class="card student-doc">
                <div class="teacher-inline teacher-file-icon">${FORMAT_ICON}<span class="teacher-badge format">${esc(m.format)}</span></div>
                <h3>${esc(m.title)}</h3>
                <small>${esc(m.author_name)} · Cập nhật ${fmtDate(m.created_at)}</small>
                <p>${esc(m.description || ('Tài liệu cho lớp ' + (m.class_name || cls) + (m.lesson_name ? ' · ' + m.lesson_name : '') + '.'))}</p>
                <a class="btn-secondary" href="/api/materials/${m.id}/download">Mở tài liệu</a>
            </article>`).join('') || T.empty(cls ? 'Chưa có tài liệu nào cho các buổi học của lớp bạn.' : 'Chưa có tài liệu.');
    }

    /* ---- Xuất .ics (giờ Việt Nam, không phụ thuộc múi giờ máy) ---- */
    const icsText = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
    const icsStamp = (d, t) => d.replace(/-/g, '') + 'T' + t.replace(':', '') + '00';
    function exportIcs() {
        const now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
        const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//STEM Lab//Lich hoc//VI', 'CALSCALE:GREGORIAN',
            'BEGIN:VTIMEZONE', 'TZID:Asia/Ho_Chi_Minh', 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:+0700', 'TZOFFSETTO:+0700', 'TZNAME:ICT', 'END:STANDARD', 'END:VTIMEZONE'];
        data.events.forEach(e => lines.push('BEGIN:VEVENT', `UID:pd-${e.id}@stem-lab`, `DTSTAMP:${now}`,
            `DTSTART;TZID=Asia/Ho_Chi_Minh:${icsStamp(e.usage_date, e.start)}`, `DTEND;TZID=Asia/Ho_Chi_Minh:${icsStamp(e.usage_date, e.end)}`,
            `SUMMARY:${icsText(e.lesson_name || e.purpose)}`, `LOCATION:${icsText(e.room_name)}`,
            `DESCRIPTION:${icsText(`Lớp ${e.class_name || data.user.class_name} · ${e.teacher_name}`)}`, 'END:VEVENT'));
        lines.push('END:VCALENDAR');
        const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar;charset=utf-8' }));
        const a = Object.assign(document.createElement('a'), { href: url, download: `lich-hoc-${data.week_start}.ics` });
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    async function load() {
        data = await T.request('/api/student/schedule' + (week ? `?week=${week}` : ''));
        week = data.week_start;
        render();
    }
    const go = target => { week = target; T.message(''); T.load(load); };

    $('week-prev').addEventListener('click', () => go(T.addDays(week, -7)));
    $('week-next').addEventListener('click', () => go(T.addDays(week, 7)));
    $('week-today').addEventListener('click', () => go(''));
    $('print-schedule').addEventListener('click', () => window.print());
    $('export-ics').addEventListener('click', () => { if (data && data.events.length) exportIcs(); });
    $('sched-table').addEventListener('click', e => {
        const b = e.target.closest('[data-event]');
        if (b) location.href = `/student/lesson-detail?id=${encodeURIComponent(b.dataset.event)}`;
    });
    T.load(load);
})();
