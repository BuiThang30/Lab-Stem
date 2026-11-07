/* ===== admin_schedule.js — Lịch phòng STEM (tuần, chỉ hiện lịch ĐÃ XÁC NHẬN) ===== */
(function () {
    'use strict';
    const { esc, api } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);

    const qs = new URLSearchParams(location.search);
    const state = { date: /^\d{4}-\d{2}-\d{2}$/.test(qs.get('date') || '') ? qs.get('date') : '', room: Number(qs.get('room')) || 0 };
    let seq = 0;

    const STATUS_TEXT = { confirmed: 'Đã xác nhận', in_use: 'Đang sử dụng', finished: 'Hoàn tất' };
    const addDays = (ymd, n) => {
        const t = new Date(ymd + 'T00:00:00Z');
        t.setUTCDate(t.getUTCDate() + n);
        return t.toISOString().slice(0, 10);
    };
    const dm = (ymd) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;
    const dmy = (ymd) => `${dm(ymd)}/${ymd.slice(0, 4)}`;

    const eventHtml = (e) => `
        <a class="sch-event ${esc(e.status)}" href="/admin/handoff-detail?type=room&id=${e.id}"
           aria-label="${esc(e.title)}, ${esc(e.start)} đến ${esc(e.end)}">
            <span class="ev-title">${esc(e.title)}</span>
            <span>${esc([e.class_name, e.teacher].filter(Boolean).join(' · '))}</span>
            <span class="ev-time">${esc(e.start)} – ${esc(e.end)}</span>
            <span class="ev-status">${esc(STATUS_TEXT[e.status] || '')}</span>
        </a>`;

    function render(res) {
        const { week, slots, events } = res;
        // Chủ nhật chỉ hiện khi có lịch
        const sundayHasEvent = events.some((e) => e.date === week.days[6].date);
        const days = sundayHasEvent ? week.days : week.days.slice(0, 6);

        $('wk-label').textContent = `Tuần ${dm(week.start)} – ${dmy(week.end)}`;
        $('wk-today').hidden = week.start <= week.today && week.today <= week.end;

        $('room-chips').innerHTML = res.rooms.map((r) =>
            `<button type="button" class="chip${r.id === res.room_id && res.rooms.length > 1 ? ' active' : ''}" data-room="${r.id}">${esc(r.name)}</button>`).join('');

        const grid = $('sch-grid');
        grid.style.setProperty('--cols', days.length);
        let html = '<div class="sch-head">Giờ</div>' + days.map((d) =>
            `<div class="sch-head${d.date === week.today ? ' today' : ''}"><span>${esc(d.label)}</span><span class="sch-date">${esc(d.short)}</span></div>`).join('');

        $('sch-empty').hidden = slots.length > 0;
        if (slots.length === 0) {
            html += ''; // chỉ giữ hàng tiêu đề + dòng thông báo bên dưới
        }
        slots.forEach((s) => {
            html += `<div class="sch-time"><span>${esc(s.start)}</span><span>${esc(s.end)}</span></div>`;
            days.forEach((d) => {
                const list = events.filter((e) => e.date === d.date && e.start === s.start && e.end === s.end);
                html += `<div class="sch-cell${d.date === week.today ? ' today' : ''}">${list.map(eventHtml).join('')}</div>`;
            });
        });
        grid.innerHTML = html;
    }

    async function load() {
        const my = ++seq;
        const p = new URLSearchParams();
        if (state.date) p.set('date', state.date);
        if (state.room) p.set('room_id', state.room);
        const { ok, data } = await api('/api/schedule?' + p);
        if (my !== seq) return;
        if (!ok || !data.success) {
            $('sch-grid').innerHTML = '';
            $('sch-empty').textContent = 'Không tải được lịch phòng. Vui lòng thử lại.';
            $('sch-empty').hidden = false;
            return;
        }
        state.date = data.week.start;
        state.room = data.room_id || 0;
        $('sch-empty').textContent = 'Tuần này chưa có lịch được xác nhận.';
        state.week = data.week;
        render(data);
        const u = new URL(location.href);
        u.searchParams.set('date', state.date);
        if (state.room) u.searchParams.set('room', state.room);
        history.replaceState(null, '', u);
    }

    $('wk-prev').addEventListener('click', () => { state.date = addDays(state.week.start, -7); load(); });
    $('wk-next').addEventListener('click', () => { state.date = addDays(state.week.start, 7); load(); });
    $('wk-today').addEventListener('click', () => { state.date = ''; load(); });
    $('room-chips').addEventListener('click', (e) => {
        const b = e.target.closest('[data-room]');
        if (!b) return;
        state.room = Number(b.dataset.room);
        load();
    });

    const toTop = $('to-top');
    window.addEventListener('scroll', () => toTop.classList.toggle('show', window.scrollY > 300), { passive: true });
    toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

    load();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) load(); });
})();
