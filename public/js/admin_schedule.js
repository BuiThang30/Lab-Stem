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

    /* Chip nối tiếp: buổi kéo dài qua nhiều tiết thì các tiết sau hiện một dòng mờ để biết phòng vẫn đang có lịch */
    const contHtml = (e) => `
        <a class="sch-event sch-cont ${esc(e.status)}" href="/admin/handoff-detail?type=room&id=${e.id}"
           aria-label="${esc(e.title)} kéo dài đến ${esc(e.end)}">
            <span class="ev-title">↳ ${esc(e.title)}</span>
        </a>`;

    const rangeLabel = (e, periods) => {
        const a = periods[e.period_from], b = periods[e.period_to];
        if (!a || a.session !== b.session) return '';
        return e.period_from === e.period_to ? a.label : `Tiết ${a.no}–${b.no}`;
    };

    const eventHtmlP = (e, periods) => {
        const tag = e.period_from >= 0 ? rangeLabel(e, periods) : '';
        const html = eventHtml(e).replace('<span class="ev-time">', `${tag ? `<span class="ev-period">${esc(tag)}</span>` : ''}<span class="ev-time">`);
        return html + (e.editable ? `<button type="button" class="sch-edit" data-edit="${e.id}">Sửa lịch</button>` : '');
    };

    /* ---------- Admin sắp xếp phòng trực tiếp ---------- */
    let options = null;
    let lastEvents = [];
    const SLOT_KEY = (p) => `${p.session}-${p.no}`;

    async function loadOptions() {
        if (options) return options;
        const { ok, data } = await api('/api/schedule/options');
        if (!ok || !data.success) throw new Error(data.message || 'Không tải được danh sách phòng và giáo viên.');
        options = data;
        return options;
    }

    // Từ "tiết bắt đầu / tiết kết thúc" (giá trị dạng morning-1) ra tham số gửi lên API
    function slotBody(v) {
        const [s1, n1] = String(v.from_slot).split('-'), [s2, n2] = String(v.to_slot || v.from_slot).split('-');
        if (s1 !== s2) throw new Error('Tiết bắt đầu và tiết kết thúc phải cùng một buổi (sáng hoặc chiều).');
        if (Number(n2) < Number(n1)) throw new Error('Tiết kết thúc không được trước tiết bắt đầu.');
        return { session: s1, from_no: Number(n1), to_no: Number(n2) };
    }

    const periodOptions = (o, end) => o.periods.map((p) => ({
        value: SLOT_KEY(p), label: `${p.session === 'morning' ? 'Sáng' : 'Chiều'} · ${p.label} (${end ? p.end : p.start})`
    }));

    // Tìm tiết tương ứng với một buổi đã có để điền sẵn khi sửa
    function slotsOf(o, e) {
        const hit = o.periods.filter((p) => p.start < e.end && p.end > e.start);
        return hit.length ? { from: SLOT_KEY(hit[0]), to: SLOT_KEY(hit[hit.length - 1]) } : { from: '', to: '' };
    }

    async function arrangeDialog(ev) {
        let o;
        try { o = await loadOptions(); } catch (err) { window.alert(err.message); return; }
        const s = ev ? slotsOf(o, ev) : { from: '', to: '' };
        const editing = !!ev;
        const customTime = editing && !s.from;   // buổi nằm ngoài khung tiết: chỉ cho đổi ngày/phòng
        window.Dialog.open({
            title: editing ? 'Sửa lịch phòng' : 'Sắp xếp phòng cho giáo viên',
            subtitle: editing ? `${ev.title} · ${ev.teacher}` : 'Lịch được xác nhận ngay, giáo viên nhận thông báo.',
            size: 'lg',
            fields: [
                editing
                    ? { type: 'info', rows: [{ label: 'Giáo viên', value: ev.teacher }] }
                    : { type: 'select', name: 'teacher_id', label: 'Giáo viên', placeholder: 'Chọn giáo viên', required: true,
                        options: o.teachers.map((t) => ({ value: t.id, label: t.full_name + (t.code ? ` (${t.code})` : '') })) },
                { type: 'row', fields: [
                    { type: 'select', name: 'room_id', label: 'Phòng', required: true, value: ev ? ev.room_id : (state.room || (o.rooms[0] && o.rooms[0].id)), options: o.rooms.map((r) => ({ value: r.id, label: r.name })) },
                    { type: 'date', name: 'usage_date', label: 'Ngày', required: true, value: ev ? ev.date : (state.date || '') }
                ] },
                ...(customTime ? [{ type: 'note', text: `Buổi này (${ev.start}–${ev.end}) nằm ngoài khung tiết, giữ nguyên giờ.`, small: true }] : [
                    { type: 'row', fields: [
                        { type: 'select', name: 'from_slot', label: 'Từ tiết', required: true, value: s.from, placeholder: 'Chọn tiết', options: periodOptions(o, false) },
                        { type: 'select', name: 'to_slot', label: 'Đến hết tiết', required: true, value: s.to, placeholder: 'Chọn tiết', options: periodOptions(o, true) }
                    ] }]),
                { type: 'row', fields: [
                    { type: 'text', name: 'class_name', label: 'Lớp', maxlength: 50, value: ev ? ev.class_name : '' },
                    { type: 'text', name: 'lesson_name', label: 'Tên bài dạy', maxlength: 200, value: ev ? ev.lesson_name : '' }
                ] },
                ...(editing ? [] : [{ type: 'textarea', name: 'purpose', label: 'Mục đích (nếu không có lớp/bài dạy)', rows: 2, maxlength: 2000 }])
            ],
            cancelLabel: 'Đóng',
            extraActions: editing ? [{ label: 'Hủy lịch này', variant: 'danger', closeFirst: true, onClick: () => cancelDialog(ev) }] : [],
            submit: { label: editing ? 'Lưu thay đổi' : 'Xếp lịch' },
            onSubmit: async (v) => {
                const body = { room_id: Number(v.room_id), usage_date: v.usage_date, class_name: v.class_name, lesson_name: v.lesson_name };
                if (!customTime) Object.assign(body, slotBody(v));
                let r;
                if (editing) r = await api(`/api/schedule/arrange/${ev.id}`, 'PUT', body);
                else r = await api('/api/schedule/arrange', 'POST', { ...body, teacher_id: Number(v.teacher_id), purpose: v.purpose });
                if (!r.ok || !r.data.success) throw new Error(r.data.message || 'Không lưu được lịch lúc này. Vui lòng thử lại.');
                if (v.room_id) state.room = Number(v.room_id);
                if (v.usage_date) state.date = v.usage_date;
                load();
            }
        });
    }

    function cancelDialog(ev) {
        window.Dialog.open({
            title: 'Hủy lịch phòng?',
            subtitle: `${ev.title} · ${ev.teacher} · ${dmy(ev.date)} ${ev.start}–${ev.end}`,
            text: 'Giáo viên sẽ nhận thông báo kèm lý do hủy.',
            size: 'sm',
            fields: [{ type: 'textarea', name: 'reason', label: 'Lý do hủy', required: true, rows: 3, maxlength: 500 }],
            cancelLabel: 'Quay lại',
            submit: { label: 'Hủy lịch', variant: 'danger' },
            onSubmit: async (v) => {
                const { ok, data } = await api(`/api/schedule/arrange/${ev.id}/cancel`, 'POST', { reason: v.reason });
                if (!ok || !data.success) throw new Error(data.message || 'Không hủy được lịch lúc này.');
                load();
            }
        });
    }

    $('btn-arrange').addEventListener('click', () => arrangeDialog(null));
    $('sch-grid').addEventListener('click', (e) => {
        const b = e.target.closest('[data-edit]');
        if (b) arrangeDialog(lastEvents.find((x) => x.id === Number(b.dataset.edit)));
    });

    function render(res) {
        const { week, periods, extra, events } = res;
        lastEvents = events;
        const slots = periods;   // luôn hiện đủ lưới tiết (sáng 5 · chiều 4)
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

        // Báo "chưa có lịch" bên dưới lưới, lưới tiết vẫn hiển thị để admin nhìn được khung giờ
        $('sch-empty').hidden = events.length > 0;

        let lastSession = '';
        periods.forEach((p, idx) => {
            if (p.session !== lastSession) {
                lastSession = p.session;
                const first = p.start, count = periods.filter((x) => x.session === p.session).length;
                html += `<div class="sch-session">${esc(p.session_label)} · ${count} tiết · bắt đầu ${esc(first)}</div>`;
            }
            html += `<div class="sch-time"><span class="sch-period-name">${esc(p.label)}</span><span>${esc(p.start)} – ${esc(p.end)}</span></div>`;
            days.forEach((d) => {
                const own = events.filter((e) => e.date === d.date && e.period_from === idx);
                const cont = events.filter((e) => e.date === d.date && e.period_from >= 0 && e.period_from < idx && e.period_to >= idx);
                html += `<div class="sch-cell sch-cell-p${d.date === week.today ? ' today' : ''}">${own.map((e) => eventHtmlP(e, periods)).join('')}${cont.map(contHtml).join('')}</div>`;
            });
        });

        if (extra.length) {
            html += '<div class="sch-session">Ngoài giờ học</div>';
            extra.forEach((s) => {
                html += `<div class="sch-time"><span class="sch-period-name">${esc(s.start)}</span><span>đến ${esc(s.end)}</span></div>`;
                days.forEach((d) => {
                    const list = events.filter((e) => e.date === d.date && e.period_from < 0 && e.start === s.start && e.end === s.end);
                    html += `<div class="sch-cell sch-cell-p${d.date === week.today ? ' today' : ''}">${list.map((e) => eventHtml(e) + (e.editable ? `<button type="button" class="sch-edit" data-edit="${e.id}">Sửa lịch</button>` : '')).join('')}</div>`;
                });
            });
        }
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
