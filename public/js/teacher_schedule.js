(function () {
    'use strict';
    const T = window.Teacher, { $, esc, fmtDate } = T;
    let rooms = [], events = [], mine = [], week = T.monday(T.today()), revision = 0;
    $('booking-date').value = $('booking-date').min = T.today();
    function showView(view) {
        document.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
        $('calendar-section').hidden = view !== 'week'; $('mine-section').hidden = view !== 'mine';
    }
    document.querySelectorAll('[data-view]').forEach(b => b.addEventListener('click', () => showView(b.dataset.view)));
    function renderMine() {
        const rows = mine.filter(b => !$('request-filter').value || b.status === $('request-filter').value);
        $('my-bookings').innerHTML = rows.map(T.bookingCard).join('') || T.empty('Không có yêu cầu phù hợp.');
        $('recent-bookings').innerHTML = mine.slice(0, 3).map(T.bookingCard).join('') || T.empty('Bạn chưa gửi yêu cầu đặt phòng.');
    }
    function renderCalendar() {
        const weekend = events.some(b => b.usage_date === T.addDays(week, 5) || b.usage_date === T.addDays(week, 6));
        const end = T.addDays(week, weekend ? 6 : 4);
        $('week-label').textContent = week.slice(0, 7) === end.slice(0, 7)
            ? `${Number(week.slice(8))} – ${Number(end.slice(8))} tháng ${Number(end.slice(5, 7))}, ${end.slice(0, 4)}`
            : `${fmtDate(week)} – ${fmtDate(end)}`;
        const days = Array.from({ length: weekend ? 7 : 5 }, (_, i) => T.addDays(week, i));
        $('calendar').classList.toggle('with-weekend', weekend);
        const starts = [...new Set(['08:00', '08:45', '09:30', '13:30', '14:15', ...events.map(b => b.start_time.slice(0, 5))])].sort();
        $('calendar').innerHTML = `<thead><tr><th scope="col">Giờ</th>${days.map((d, i) => `<th scope="col">${['THỨ HAI', 'THỨ BA', 'THỨ TƯ', 'THỨ NĂM', 'THỨ SÁU', 'THỨ BẢY', 'CHỦ NHẬT'][i]} · ${d.slice(8)}</th>`).join('')}</tr></thead><tbody>${starts.map(time => `<tr><td>${time}</td>${days.map(date => {
            const rows = events.filter(b => b.usage_date === date && b.start_time.slice(0, 5) === time);
            if (rows.length) return `<td>${rows.map(b => `<button type="button" class="calendar-event ${b.status}" data-event="${b.id}"><strong>${esc(b.lesson_name || b.purpose)}</strong><span>${esc(b.class_name || '')} · ${esc(b.teacher_name)}</span><span>${esc(b.start_time)} – ${esc(b.end_time)}</span>${T.badge(b.status)}</button>`).join('')}</td>`;
            const occupied = events.some(b => b.usage_date === date && b.start_time < time && b.end_time > time);
            const past = date < T.today() || (date === T.today() && time <= new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 5));
            return `<td><button type="button" class="calendar-empty" data-slot="${date}|${time}" ${occupied || past || !rooms.length ? 'disabled' : ''} aria-label="${occupied ? 'Đang sử dụng' : 'Đăng ký'} ${fmtDate(date)}, ${time}">${occupied ? 'Đang sử dụng' : 'Trống'}</button></td>`;
        }).join('')}</tr>`).join('')}</tbody>`;
    }
    async function loadCalendar() {
        const current = ++revision;
        const data = await T.request('/api/bookings/schedule?' + new URLSearchParams({ start_date: week, end_date: T.addDays(week, 6), room_id: $('room-filter').value }));
        if (current !== revision) return;
        events = data.data; renderCalendar();
    }
    async function load() {
        const [roomData, mineData] = await Promise.all([T.request('/api/bookings/rooms'), T.request('/api/bookings/mine')]);
        rooms = roomData.data; mine = mineData.data;
        const options = rooms.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('') || '<option value="">Chưa có phòng hoạt động</option>';
        $('room-filter').innerHTML = options;
        $('booking-room').value = $('room-filter').value;
        $('booking-room-label').textContent = `${rooms[0]?.name || 'Chưa có phòng hoạt động'} · Chờ quản lý phê duyệt`;
        $('booking-submit').disabled = !rooms.length;
        renderMine(); await loadCalendar();
    }
    $('room-filter').addEventListener('change', () => { $('booking-room').value = $('room-filter').value; $('booking-room-label').textContent = `${rooms.find(r => String(r.id) === $('room-filter').value)?.name || ''} · Chờ quản lý phê duyệt`; T.load(loadCalendar); });
    const changeWeek = n => { week = T.addDays(week, n); T.load(loadCalendar); };
    $('week-prev').addEventListener('click', () => changeWeek(-7)); $('week-next').addEventListener('click', () => changeWeek(7));
    $('week-today').addEventListener('click', () => { week = T.monday(T.today()); T.load(loadCalendar); });
    $('request-filter').addEventListener('change', renderMine);
    $('calendar').addEventListener('click', e => {
        const event = e.target.closest('[data-event]');
        if (event) return T.bookingDetail(mine.find(b => b.id === Number(event.dataset.event)) || events.find(b => b.id === Number(event.dataset.event)));
        const slot = e.target.closest('[data-slot]'); if (!slot) return;
        const [date, time] = slot.dataset.slot.split('|');
        $('booking-date').value = date; $('booking-start').value = time;
        const minutes = Math.min(1439, Number(time.slice(0, 2)) * 60 + Number(time.slice(3)) + 45);
        $('booking-end').value = `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
        $('booking-room').value = $('room-filter').value;
        $('booking-form').scrollIntoView({ block: 'start' }); $('booking-start').focus();
    });
    document.addEventListener('click', e => { const b = e.target.closest('[data-booking]'); if (b) T.bookingDetail(mine.find(x => x.id === Number(b.dataset.booking))); });
    $('is-class').addEventListener('change', () => {
        $('class-fields').hidden = !$('is-class').checked;
        $('booking-class').required = $('booking-lesson').required = $('is-class').checked;
    });
    $('booking-form').addEventListener('submit', async e => {
        e.preventDefault(); $('booking-error').hidden = true; $('booking-submit').disabled = true;
        try {
            const result = await T.request('/api/bookings', 'POST', { room_id: Number($('booking-room').value), usage_date: $('booking-date').value,
                start_time: $('booking-start').value, end_time: $('booking-end').value, is_class_schedule: $('is-class').checked,
                class_name: $('booking-class').value, lesson_name: $('booking-lesson').value, purpose: $('booking-purpose').value });
            T.message(`Đã gửi yêu cầu PD-${String(result.booking_id).padStart(4, '0')}. Vui lòng chờ quản lý phê duyệt.`);
            $('booking-form').reset(); $('class-fields').hidden = false; $('booking-class').required = $('booking-lesson').required = true;
            $('booking-room').value = $('room-filter').value;
            $('booking-date').value = T.today();
            mine = (await T.request('/api/bookings/mine')).data; renderMine(); await loadCalendar();
            $('page-message').scrollIntoView({ block: 'center' });
        } catch (error) { $('booking-error').textContent = error.message; $('booking-error').hidden = false; $('booking-error').focus(); }
        finally { $('booking-submit').disabled = !rooms.length; }
    });
    if (new URLSearchParams(location.search).get('view') === 'mine') showView('mine');
    T.load(load);
})();
