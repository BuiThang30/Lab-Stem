(function () {
    'use strict';
    const T = window.Teacher, { $, esc, fmtDate } = T;
    let rooms = [], events = [], mine = [], periods = [], week = T.monday(T.today()), revision = 0;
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
        // Luôn hiện Thứ 2 – Thứ 7; Chủ nhật chỉ hiện khi có lịch
        const weekend = events.some(b => b.usage_date === T.addDays(week, 6));
        const end = T.addDays(week, weekend ? 6 : 5);
        $('week-label').textContent = week.slice(0, 7) === end.slice(0, 7)
            ? `${Number(week.slice(8))} – ${Number(end.slice(8))} tháng ${Number(end.slice(5, 7))}, ${end.slice(0, 4)}`
            : `${fmtDate(week)} – ${fmtDate(end)}`;
        const days = Array.from({ length: weekend ? 7 : 6 }, (_, i) => T.addDays(week, i));
        $('calendar').classList.toggle('with-weekend', true);
        const nowVn = new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 5);
        const rowsOf = [...periods];
        // Buổi đặt cũ nằm ngoài khung tiết vẫn hiển thị ở hàng riêng, không bị mất
        events.forEach(b => { if (!periods.some(p => p.start < b.end_time.slice(0, 5) && p.end > b.start_time.slice(0, 5))) rowsOf.push({ extra: true, start: b.start_time.slice(0, 5), end: b.end_time.slice(0, 5), label: 'Ngoài tiết', session: 'extra' }); });
        const uniq = [...new Map(rowsOf.map(p => [p.session + '|' + p.start, p])).values()];
        let lastSession = '';
        $('calendar').innerHTML = `<thead><tr><th scope="col">Tiết</th>${days.map((d, i) => `<th scope="col">${['THỨ HAI', 'THỨ BA', 'THỨ TƯ', 'THỨ NĂM', 'THỨ SÁU', 'THỨ BẢY', 'CHỦ NHẬT'][i]} · ${d.slice(8)}</th>`).join('')}</tr></thead><tbody>${uniq.map(p => {
            const head = p.session !== lastSession ? `<tr class="sched-session"><th colspan="${days.length + 1}" scope="colgroup">${esc(p.session_label || 'Ngoài khung tiết')}</th></tr>` : '';
            lastSession = p.session;
            const first = (b) => {
                const hit = periods.filter(x => x.start < b.end_time.slice(0, 5) && x.end > b.start_time.slice(0, 5));
                return p.extra ? b.start_time.slice(0, 5) === p.start : (hit.length && hit[0].start === p.start && hit[0].session === p.session);
            };
            return head + `<tr><td>${esc(p.label)}<br><small>${p.start} – ${p.end}</small></td>${days.map(date => {
                const rows = events.filter(b => b.usage_date === date && first(b));
                if (rows.length) return `<td>${rows.map(b => `<button type="button" class="calendar-event ${b.status}" data-event="${b.id}"><strong>${esc(b.lesson_name || b.purpose)}</strong><span>${esc(b.class_name || '')} · ${esc(b.teacher_name)}</span><span>${esc(b.start_time.slice(0, 5))} – ${esc(b.end_time.slice(0, 5))}</span>${T.badge(b.status)}</button>`).join('')}</td>`;
                if (p.extra) return '<td></td>';
                const occupied = events.some(b => b.usage_date === date && b.start_time.slice(0, 5) < p.end && b.end_time.slice(0, 5) > p.start);
                const past = date < T.today() || (date === T.today() && p.start <= nowVn);
                return `<td><button type="button" class="calendar-empty" data-slot="${date}|${p.start}" ${occupied || past || !rooms.length ? 'disabled' : ''} aria-label="${occupied ? 'Đang sử dụng' : 'Đăng ký'} ${fmtDate(date)}, ${esc(p.label)} (${esc(p.session_label)})">${occupied ? 'Đang sử dụng' : 'Trống'}</button></td>`;
            }).join('')}</tr>`;
        }).join('')}</tbody>`;
    }
    /* Các tiết đã có người dùng trong ngày + phòng đang chọn (cùng quy tắc với máy chủ: đã xác nhận / đã kết thúc của mọi người, hoặc yêu cầu chờ duyệt của chính mình) */
    let dayEvents = [], dayRevision = 0;
    const nowVn = () => new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 5);
    const periodState = (p) => {
        const date = $('booking-date').value;
        if (date && (date < T.today() || (date === T.today() && p.start <= nowVn()))) return 'past';
        return dayEvents.some(b => b.start_time.slice(0, 5) < p.end && b.end_time.slice(0, 5) > p.start) ? 'busy' : 'free';
    };
    function fillPeriodSelects() {
        const keepS = $('booking-start').value, keepE = $('booking-end').value;
        const note = (st) => st === 'busy' ? ' · đã có lịch' : st === 'past' ? ' · đã qua' : '';
        const opt = (p, v, st) => `<option value="${v}" data-session="${p.session}" data-no="${p.no}" data-state="${st}"${st === 'free' ? '' : ' disabled'}>${esc(p.session_label)} · ${esc(p.label)} (${v})${note(st)}</option>`;
        $('booking-start').innerHTML = periods.map(p => opt(p, p.start, periodState(p))).join('');
        $('booking-end').innerHTML = periods.map(p => opt(p, p.end, periodState(p))).join('');
        const firstFree = [...$('booking-start').options].find(o => !o.disabled);
        $('booking-start').value = keepS && [...$('booking-start').options].some(o => o.value === keepS && !o.disabled) ? keepS : (firstFree ? firstFree.value : '');
        syncEnd(keepE);
        const full = !firstFree;
        $('busy-note').textContent = full ? 'Ngày này không còn tiết trống. Hãy chọn ngày khác.' : 'Tiết hiển thị mờ là tiết đã có lịch (hoặc đã qua) nên không chọn được.';
        $('booking-submit').disabled = full || !rooms.length;
    }
    // "Đến tiết": cùng buổi, không trước "Từ tiết", và mọi tiết ở giữa phải còn trống
    function syncEnd(keep) {
        const s = $('booking-start').selectedOptions[0];
        if (!s || s.disabled) { [...$('booking-end').options].forEach(o => { o.disabled = true; }); $('booking-end').value = ''; updateAuto(); return; }
        const sNo = Number(s.dataset.no); let blocked = false;
        [...$('booking-end').options].forEach(o => {
            const same = o.dataset.session === s.dataset.session, no = Number(o.dataset.no);
            if (same && no >= sNo && o.dataset.state !== 'free') blocked = true;
            o.disabled = !same || no < sNo || blocked;
            o.hidden = !same || no < sNo;
        });
        const want = keep && [...$('booking-end').options].find(o => o.value === keep && !o.disabled);
        const def = [...$('booking-end').options].find(o => !o.disabled && Number(o.dataset.no) === sNo);
        $('booking-end').value = want ? want.value : (def ? def.value : '');
        updateAuto();
    }
    function updateAuto() {
        $('auto-teacher').textContent = document.getElementById('shell-fullname').textContent || '—';
        $('auto-room').textContent = rooms.find(r => String(r.id) === $('booking-room').value)?.name || rooms[0]?.name || 'Chưa có phòng hoạt động';
        const s = $('booking-start').selectedOptions[0], e = $('booking-end').selectedOptions[0];
        $('auto-time').textContent = s && e && s.value && e.value
            ? `${s.value} – ${e.value} · ${s.dataset.session === 'morning' ? 'Buổi sáng' : 'Buổi chiều'}, tiết ${s.dataset.no}${s.dataset.no === e.dataset.no ? '' : '–' + e.dataset.no}`
            : 'Chọn ngày và tiết';
    }
    async function loadDay() {
        const my = ++dayRevision, date = $('booking-date').value;
        if (!date || !$('booking-room').value) { dayEvents = []; fillPeriodSelects(); return; }
        try {
            const d = await T.request('/api/bookings/schedule?' + new URLSearchParams({ start_date: date, end_date: date, room_id: $('booking-room').value }));
            if (my !== dayRevision) return;
            dayEvents = d.data;
        } catch (e) { if (my !== dayRevision) return; dayEvents = []; }
        fillPeriodSelects();
    }
    $('booking-date').addEventListener('change', loadDay);
    $('booking-start').addEventListener('change', () => syncEnd());
    $('booking-end').addEventListener('change', updateAuto);
    async function loadCalendar() {
        const current = ++revision;
        const data = await T.request('/api/bookings/schedule?' + new URLSearchParams({ start_date: week, end_date: T.addDays(week, 6), room_id: $('room-filter').value }));
        if (current !== revision) return;
        events = data.data; renderCalendar();
    }
    async function load() {
        const [roomData, mineData, periodData] = await Promise.all([T.request('/api/bookings/rooms'), T.request('/api/bookings/mine'), T.request('/api/bookings/periods')]);
        rooms = roomData.data; mine = mineData.data; periods = periodData.periods;
        const options = rooms.map(r => `<option value="${r.id}">${esc(r.name)}</option>`).join('') || '<option value="">Chưa có phòng hoạt động</option>';
        $('room-filter').innerHTML = options;
        $('booking-room').value = $('room-filter').value;
        $('booking-room-label').textContent = `${rooms[0]?.name || 'Chưa có phòng hoạt động'} · Chờ quản lý phê duyệt`;
        $('booking-submit').disabled = !rooms.length;
        renderMine(); await Promise.all([loadCalendar(), loadDay()]);
    }
    $('room-filter').addEventListener('change', () => { $('booking-room').value = $('room-filter').value; $('booking-room-label').textContent = `${rooms.find(r => String(r.id) === $('room-filter').value)?.name || ''} · Chờ quản lý phê duyệt`; T.load(loadCalendar); loadDay(); });
    const changeWeek = n => { week = T.addDays(week, n); T.load(loadCalendar); };
    $('week-prev').addEventListener('click', () => changeWeek(-7)); $('week-next').addEventListener('click', () => changeWeek(7));
    $('week-today').addEventListener('click', () => { week = T.monday(T.today()); T.load(loadCalendar); });
    $('request-filter').addEventListener('change', renderMine);
    $('calendar').addEventListener('click', e => {
        const event = e.target.closest('[data-event]');
        if (event) return T.bookingDetail(mine.find(b => b.id === Number(event.dataset.event)) || events.find(b => b.id === Number(event.dataset.event)));
        const slot = e.target.closest('[data-slot]'); if (!slot) return;
        const [date, time] = slot.dataset.slot.split('|');
        $('booking-date').value = date; $('booking-room').value = $('room-filter').value;
        loadDay().then(() => { $('booking-start').value = time; syncEnd(); const p = periods.find(x => x.start === time); if (p && ![...$('booking-end').options].find(o => o.value === p.end && o.disabled)) { $('booking-end').value = p.end; updateAuto(); } });
        $('booking-room').value = $('room-filter').value;
        $('booking-form').scrollIntoView({ block: 'start' }); $('booking-start').focus();
    });
    document.addEventListener('click', e => { const b = e.target.closest('[data-booking]'); if (b) T.bookingDetail(mine.find(x => x.id === Number(b.dataset.booking))); });
    $('booking-form').addEventListener('submit', async e => {
        e.preventDefault(); $('booking-error').hidden = true; $('booking-submit').disabled = true;
        try {
            const result = await T.request('/api/bookings', 'POST', { room_id: Number($('booking-room').value), usage_date: $('booking-date').value,
                start_time: $('booking-start').value, end_time: $('booking-end').value, is_class_schedule: !!$('booking-class').value.trim(),
                class_name: $('booking-class').value, lesson_name: $('booking-lesson').value, purpose: $('booking-purpose').value,
                subject_group: $('booking-group').value, attendees: $('booking-attendees').value });
            T.message(`Đã gửi yêu cầu PD-${String(result.booking_id).padStart(4, '0')}. Vui lòng chờ quản lý phê duyệt.`);
            $('booking-form').reset();
            $('booking-room').value = $('room-filter').value;
            $('booking-date').value = T.today();
            mine = (await T.request('/api/bookings/mine')).data; renderMine(); await Promise.all([loadCalendar(), loadDay()]);
            $('page-message').scrollIntoView({ block: 'center' });
        } catch (error) { $('booking-error').textContent = error.message; $('booking-error').hidden = false; $('booking-error').focus(); }
        finally { $('booking-submit').disabled = !rooms.length || !$('booking-start').value; }
    });
    T.request('/api/bookings/groups').then(r => { $('booking-group').innerHTML += r.data.map(g => `<option value="${esc(g)}">${esc(g)}</option>`).join(''); }).catch(() => {});
    if (new URLSearchParams(location.search).get('view') === 'mine') showView('mine');
    T.load(load);
})();
