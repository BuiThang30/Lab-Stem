/* ===== student_schedule.js — Lịch học của lớp (học sinh) =====
 * GET /api/student/schedule?week=YYYY-MM-DD · chỉ buổi học giáo viên đã công bố cho lớp của mình. */
(function () {
    'use strict';
    const T = window.Teacher, { $, esc, fmtDate } = T;

    const DAYS = ['THỨ HAI', 'THỨ BA', 'THỨ TƯ', 'THỨ NĂM', 'THỨ SÁU', 'THỨ BẢY', 'CHỦ NHẬT'];
    let periods = [];   // khung tiết của trường: sáng 5 tiết từ 07:00 · chiều 4 tiết từ 13:30 (GET /api/bookings/periods)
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
            const hm = t => String(t).slice(0, 5);
            // Mỗi buổi học nằm ở hàng của tiết đầu tiên mà nó chạm tới; buổi ngoài khung tiết có hàng riêng
            const firstPeriod = e => periods.find(p => p.start < hm(e.end) && p.end > hm(e.start));
            const rows = periods.map(p => ({ key: p.session + '|' + p.start, p }));
            data.events.forEach(e => { if (!firstPeriod(e)) { const k = 'x|' + hm(e.start) + '|' + hm(e.end); if (!rows.some(r => r.key === k)) rows.push({ key: k, extra: { start: hm(e.start), end: hm(e.end) } }); } });
            const cell = (d, r) => {
                const list = data.events.filter(x => {
                    if (x.usage_date !== d) return false;
                    const fp = firstPeriod(x);
                    return r.extra ? (!fp && hm(x.start) === r.extra.start && hm(x.end) === r.extra.end) : (fp && fp.session === r.p.session && fp.start === r.p.start);
                });
                return `<td class="${list.length ? '' : 'sched-empty'}">${list.map(ev => `
                    <button type="button" class="calendar-event sched-event" data-event="${ev.id}">
                        <strong>${esc(ev.lesson_name || ev.purpose)}</strong>
                        <span>${esc(ev.class_name || cls)} · ${esc(ev.teacher_name)}</span>
                        <span class="sched-time">${esc(hm(ev.start))} – ${esc(hm(ev.end))}</span>
                        <span class="sched-status">${esc(STATUS[ev.status] || ev.status)}</span>
                    </button>`).join('')}</td>`;
            };
            let lastSession = '';
            $('sched-table').innerHTML = `
                <thead><tr><th scope="col">Tiết</th>${days.map((d, i) => `<th scope="col"${d === data.today ? ' class="today" aria-current="date"' : ''}>${DAYS[i]}<br>${dm(d)}</th>`).join('')}</tr></thead>
                <tbody>${rows.map(r => {
                    const session = r.p ? r.p.session : 'extra';
                    const head = session !== lastSession ? `<tr class="sched-session"><th colspan="${days.length + 1}" scope="colgroup">${esc(r.p ? r.p.session_label : 'Ngoài khung tiết')}</th></tr>` : '';
                    lastSession = session;
                    const label = r.p ? `${esc(r.p.label)}<br>${r.p.start} – ${r.p.end}` : `${r.extra.start}<br>${r.extra.end}`;
                    return head + `<tr><th scope="row" class="sched-hour">${label}</th>${days.map(d => cell(d, r)).join('')}</tr>`;
                }).join('')}</tbody>`;
        }
        $('sched-table').classList.toggle('with-weekend', hasWeekend());

        $('sched-docs').innerHTML = data.materials.map(m => `
            <article class="card student-doc">
                <div class="teacher-inline teacher-file-icon">${FORMAT_ICON}<span class="teacher-badge format">${esc(m.format)}</span></div>
                <h3>${esc(m.title)}</h3>
                <small>${esc(m.author_name)} · Cập nhật ${fmtDate(m.created_at)}</small>
                <p>${esc(m.description || ('Tài liệu cho lớp ' + (m.class_name || cls) + (m.lesson_name ? ' · ' + m.lesson_name : '') + '.'))}</p>
                ${m.url ? `<a class="btn-secondary" href="/student/material-detail?id=${m.id}">Mở tài liệu</a>` : `<a class="btn-secondary" href="/api/materials/${m.id}/download">Tải xuống</a>`}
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
        if (!periods.length) periods = (await T.request('/api/bookings/periods')).periods;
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
