/* ===== admin_handoff_detail.js — chi tiết phiếu: bàn giao · kiểm tra & nhận trả · xem lại =====
   Dùng chung cho phiếu mượn thiết bị (type=equipment) và phiếu dùng phòng (type=room).
   Giai đoạn do server trả về: waiting (chờ bàn giao) · active (đang mượn / đang dùng) · done (đã trả). */
(function () {
    'use strict';
    const { esc, fmtDate, fmtDateTime, hm, personLine, api, ICON_CHECK } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);

    const params = new URLSearchParams(location.search);
    const type = params.get('type');
    const id = Number(params.get('id'));
    let banner = '';
    let busy = false;

    const ICON_CLOCK = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7.5V12l3 2"/></svg>';
    const ICON_ARROW = '<svg class="loan-arrow" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

    const DELIVER_OPTIONS = [['ok', 'Hoạt động bình thường'], ['worn', 'Đã qua sử dụng nhiều, vẫn dùng được']];
    const RETURN_OPTIONS = [['ok', 'Đầy đủ · Hoạt động bình thường'], ['damaged', 'Hỏng / cần kiểm tra']];
    const COND_TEXT = { ok: 'Hoạt động bình thường', worn: 'Đã qua sử dụng nhiều', damaged: 'Hỏng / cần kiểm tra' };

    const pad = (n) => String(n).padStart(2, '0');
    const nowText = () => {
        const t = new Date();
        return `${pad(t.getDate())}/${pad(t.getMonth() + 1)}/${t.getFullYear()} · ${pad(t.getHours())}:${pad(t.getMinutes())}`;
    };

    const row = (label, value) => `
        <div class="info-row">
            <span class="info-label">${esc(label)}</span>
            <span class="info-value">${esc(value)}</span>
        </div>`;

    /* ---------- Tiến trình ---------- */
    const steps = (d) => {
        const names = ['Gửi yêu cầu', 'Được phê duyệt', d.type === 'room' ? 'Nhận chìa khóa' : 'Nhận thiết bị', 'Hoàn tất trả'];
        const cur = d.stage === 'waiting' ? 1 : d.stage === 'active' ? 2 : 4;
        return names.map((n, i) => {
            const done = i < cur;
            const sub = done ? 'Đã hoàn tất' : i === cur ? 'Bước hiện tại' : 'Chưa thực hiện';
            const html = `
                <div class="loan-step${i > cur ? ' todo' : ''}">
                    <div class="loan-step-title">${done ? ICON_CHECK : ICON_CLOCK}<span>${esc(n)}</span></div>
                    <div class="loan-step-sub">${sub}</div>
                </div>`;
            return i ? ICON_ARROW + html : html;
        }).join('');
    };

    /* ---------- Cột trái ---------- */
    const whoText = (d) => d.role === 'student'
        ? `${d.full_name}${d.class_name ? ' · Lớp ' + d.class_name : ''}`
        : [d.full_name, personLine(d)].filter(Boolean).join(' · ');

    const itemFields = (d, i) => {
        if (d.stage === 'waiting') {
            const max = Math.min(i.requested, i.available);
            return `
                <div class="ho-item-fields">
                    <label class="field"><span>Số lượng giao</span>
                        <input type="number" inputmode="numeric" min="0" max="${i.requested}" value="${max}" data-qty="${i.equipment_id}"></label>
                    <label class="field"><span>Tình trạng</span>
                        <select data-cond="${i.equipment_id}">${DELIVER_OPTIONS.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></label>
                </div>`;
        }
        if (i.outstanding <= 0) return '';
        return `
            <div class="ho-item-fields">
                <label class="field"><span>Số lượng trả</span>
                    <input type="number" inputmode="numeric" min="0" max="${i.outstanding}" value="${i.outstanding}" data-qty="${i.equipment_id}"></label>
                <label class="field"><span>Tình trạng</span>
                    <select data-cond="${i.equipment_id}">${RETURN_OPTIONS.map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('')}</select></label>
            </div>`;
    };

    const itemMeta = (d, i) => {
        if (d.stage === 'waiting') {
            const lack = i.available < i.requested;
            return `Yêu cầu ${i.requested} · Khả dụng ${i.available}${lack ? ' <span class="lack-text">· Không đủ số lượng</span>' : ''}`;
        }
        const base = `Đã giao ${i.delivered_qty ?? 0} · Đã nhận lại ${i.returned_qty}`;
        if (d.stage === 'done') return `${base}${i.returned_condition ? ' · ' + (COND_TEXT[i.returned_condition] || '') : ''}`;
        return i.outstanding > 0 ? `${base} · Còn ${i.outstanding}` : `${base} · Đã nhận đủ`;
    };

    const localToday = () => {
        const t = new Date();
        return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
    };

    /* Ngày nhận lại: chờ bàn giao → ô chọn ngày (mặc định theo ngày người mượn đề nghị, admin được chỉnh);
       đang mượn → ngày đã hẹn, báo quá hạn nếu có; đã trả → ngày hẹn + ngày thực nhận lại */
    const returnDateRows = (d) => {
        const planned = fmtDate(d.expected_return_date);
        const asked = d.requested_return_date && d.requested_return_date !== d.expected_return_date
            ? row('Người mượn đề nghị', fmtDate(d.requested_return_date)) : '';
        if (d.stage === 'waiting') {
            return `<label class="field"><span>Ngày nhận lại</span>
                    <input type="date" id="f-return-date" value="${esc(d.expected_return_date)}" min="${localToday()}"></label>
                    <p class="ho-hint">Người mượn đề nghị trả ngày ${esc(planned)}. Có thể chỉnh lại nếu hai bên hẹn ngày khác.</p>`;
        }
        if (d.stage === 'active') {
            return row('Ngày nhận lại', planned + (d.late_days > 0 ? ` · quá hạn ${d.late_days} ngày` : '')) + asked;
        }
        const actual = d.returned_at ? fmtDateTime(d.returned_at).split(' · ')[0] : '—';
        return row('Ngày nhận lại (hẹn)', planned) + asked + row('Ngày nhận lại thực tế', actual);
    };

    const left = (d) => {
        const rows = d.type === 'room'
            ? row('Người mượn', whoText(d)) + row('Mục đích', d.purpose || '—')
              + row('Thời gian', `${fmtDate(d.usage_date)} · ${hm(d.start_time)} – ${hm(d.end_time)}`) + row('Phòng', d.room_name)
            : row('Người mượn', whoText(d)) + row('Mục đích', d.purpose || '—') + returnDateRows(d);
        const log = (d.handed_at ? row('Bàn giao lúc', fmtDateTime(d.handed_at)) : '')
                  + (d.returned_at ? row('Nhận trả lúc', fmtDateTime(d.returned_at)) : '');

        const heading = d.stage === 'waiting' ? (d.type === 'room' ? 'Chìa khóa bàn giao' : 'Thiết bị thực giao')
                      : d.stage === 'active' ? (d.type === 'room' ? 'Chìa khóa nhận trả' : 'Thiết bị thực nhận')
                      : (d.type === 'room' ? 'Chìa khóa phòng' : 'Thiết bị đã giao & nhận');

        const body = d.type === 'room'
            ? `<div class="ho-item"><span class="ho-item-name">${esc(d.room_name)} · 1 chìa khóa</span>
                   <span class="ho-item-meta">${d.stage === 'waiting' ? 'Giao chìa khóa phòng cho người mượn.' : d.stage === 'active' ? 'Người mượn đang giữ chìa khóa phòng.' : 'Đã nhận lại chìa khóa phòng.'}</span></div>`
            : (d.items.map((i) => `
                <div class="ho-item${d.stage === 'waiting' && i.available < i.requested ? ' lack' : ''}">
                    <span class="ho-item-name">${esc(i.name)}</span>
                    <span class="ho-item-meta">${itemMeta(d, i)}</span>
                    ${d.stage === 'done' ? '' : itemFields(d, i)}
                </div>`).join('') || '<p class="ho-item-meta">Phiếu chưa có thiết bị.</p>');

        let note;
        if (d.stage === 'done') {
            note = (d.handover_note ? `<div class="ho-summary-note"><div class="note-title">Ghi chú bàn giao</div><div class="note-text">${esc(d.handover_note)}</div></div>` : '')
                 + (d.return_note ? `<div class="ho-summary-note"><div class="note-title">Ghi chú nhận trả</div><div class="note-text">${esc(d.return_note)}</div></div>` : '');
        } else {
            note = `<label class="field"><span class="sr-only">Ghi chú kiểm tra</span>
                <textarea id="f-note" placeholder="Ghi chú kiểm tra" maxlength="500" rows="4"></textarea></label>`;
        }
        return `${rows}${log}<h2>${esc(heading)}</h2>${body}${note}`;
    };

    /* ---------- Cột phải ---------- */
    const statusBadge = (d) => {
        if (d.stage === 'waiting') return '<span class="badge-success">Đã duyệt · Chờ nhận</span>';
        if (d.stage === 'done') return `<span class="badge-success">${d.type === 'room' ? 'Hoàn tất' : 'Đã trả'}</span>`;
        if (d.overdue) return '<span class="badge-error">Quá hạn</span>';
        return d.type === 'room' ? '<span class="badge-success">Đang sử dụng</span>' : '<span class="badge-neutral">Đang mượn</span>';
    };

    const backHref = (d) => `/admin/handoffs?tab=${d.stage === 'waiting' ? 'pending' : d.stage === 'active' ? 'borrowing' : 'history'}`;
    const bannerHtml = () => banner ? `<div class="alert alert-success" role="status">${ICON_CHECK}<div class="alert-title">${esc(banner)}</div></div>` : '';

    const right = (d) => {
        const back = `<a class="btn-secondary as-link" href="${backHref(d)}">Về danh sách giao nhận</a>`;
        if (d.stage === 'done') {
            return `${bannerHtml()}${statusBadge(d)}<h2 class="ho-card-title">Kết quả xử lý</h2>
                ${d.returned_at ? `<span class="info-label">Hoàn tất lúc ${esc(fmtDateTime(d.returned_at))}</span>` : ''}${back}`;
        }
        const waiting = d.stage === 'waiting';
        const title = waiting ? (d.type === 'room' ? 'Chỉ xác nhận khi đã giao chìa khóa' : 'Chỉ xác nhận khi đã giao đồ') : 'Kiểm tra trước khi hoàn tất';
        const confirmText = waiting ? 'Người mượn đã nhận và ký xác nhận.' : 'Người trả đã ký xác nhận.';
        const primary = waiting ? 'Xác nhận bàn giao' : d.type === 'room' ? 'Xác nhận nhận trả phòng' : 'Xác nhận nhận trả';
        const issue = !waiting && d.type === 'equipment' ? `
            <p class="ho-hint">Nếu thiếu hoặc hỏng, ghi nhận phần thực trả và mở sự cố. Không đánh dấu đã trả đủ khi còn thiết bị chưa nhận.</p>
            <button type="button" class="btn-danger" id="btn-issue">Ghi nhận thiếu / hỏng</button>` : '';
        return `
            ${bannerHtml()}
            ${statusBadge(d)}
            <h2 class="ho-card-title">${esc(title)}</h2>
            <label class="field"><span>Người phụ trách</span><input type="text" value="${esc(d.handler)}" readonly></label>
            <label class="field"><span>${waiting ? 'Thời điểm bàn giao' : 'Thời điểm nhận trả'}</span><input type="text" value="${esc(nowText())}" readonly></label>
            <label class="choice"><input type="checkbox" id="f-confirm"><span>${esc(confirmText)}</span></label>
            <div class="form-error" id="f-error" role="alert" hidden></div>
            <button type="button" class="btn-primary" id="btn-main">${esc(primary)}</button>
            ${issue}
            ${back}`;
    };


    /* ---------- Phiếu phòng (bàn giao chìa khóa · nhận trả phòng) ---------- */
    const ROOM_HANDOVER_OPTIONS = [['ready', 'Sẵn sàng sử dụng'], ['cleaning', 'Cần dọn nhẹ, vẫn sử dụng được']];
    const ROOM_RETURN_OPTIONS = [['tidy', 'Đã dọn gọn, tắt điện và khóa cửa'], ['untidy', 'Chưa dọn gọn, cần nhắc nhở']];
    const ROOM_COND_TEXT = Object.fromEntries(ROOM_HANDOVER_OPTIONS.concat(ROOM_RETURN_OPTIONS));
    const DEFAULT_ROOM_NOTE = 'Kiểm tra thiết bị trong phòng và xác nhận với giáo viên.';
    const roomShort = (d) => String(d.room_name || '').replace(/^Phòng\s+/i, '');

    const roomLeft = (d) => {
        const rows = row('Giáo viên', d.full_name) + row('Buổi học', d.lesson_name || d.purpose || '—')
            + row('Thời gian', `${fmtDate(d.usage_date)} · ${hm(d.start_time)} – ${hm(d.end_time)}`) + row('Phòng', roomShort(d));
        if (d.stage === 'done') {
            return rows
                + row('Bàn giao lúc', d.handed_at ? fmtDateTime(d.handed_at) : '—')
                + row('Số chìa khóa bàn giao', d.handover_keys ?? '—')
                + row('Tình trạng lúc giao', ROOM_COND_TEXT[d.handover_condition] || '—')
                + row('Nhận trả lúc', d.returned_at ? fmtDateTime(d.returned_at) : '—')
                + row('Số chìa khóa nhận lại', d.return_keys ?? '—')
                + row('Tình trạng lúc nhận', ROOM_COND_TEXT[d.return_condition] || '—')
                + (d.handover_note ? `<div class="ho-summary-note"><div class="note-title">Ghi chú bàn giao</div><div class="note-text">${esc(d.handover_note)}</div></div>` : '')
                + (d.return_note ? `<div class="ho-summary-note"><div class="note-title">Ghi chú nhận trả</div><div class="note-text">${esc(d.return_note)}</div></div>` : '');
        }
        const waiting = d.stage === 'waiting';
        const opts = (waiting ? ROOM_HANDOVER_OPTIONS : ROOM_RETURN_OPTIONS).map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
        const given = d.handover_keys || 1;
        return `${rows}
            <label class="field"><span>${waiting ? 'Số chìa khóa bàn giao' : 'Số chìa khóa nhận lại'}</span>
                <input type="number" inputmode="numeric" id="f-keys" min="${waiting ? 1 : 0}" max="${waiting ? 10 : given}" value="${waiting ? 1 : given}"></label>
            <label class="field"><span>Tình trạng phòng</span><select id="f-cond">${opts}</select></label>
            <label class="field"><span>Ghi chú kiểm tra</span>
                <textarea id="f-note" maxlength="500" rows="4">${esc(DEFAULT_ROOM_NOTE)}</textarea></label>`;
    };

    const roomRight = (d) => {
        const back = `<a class="btn-secondary as-link" href="${backHref(d)}">Về giao nhận</a>`;
        if (d.stage === 'done') {
            return `${bannerHtml()}${statusBadge(d)}<h2 class="ho-card-title">Kết quả xử lý</h2>
                ${d.returned_at ? `<span class="info-label">Hoàn tất lúc ${esc(fmtDateTime(d.returned_at))}</span>` : ''}${back}`;
        }
        const waiting = d.stage === 'waiting';
        return `
            ${bannerHtml()}
            <h2 class="ho-card-title">${waiting ? 'Bàn giao chìa khóa' : 'Hoàn tất nhận trả phòng'}</h2>
            <label class="field"><span>Người phụ trách</span><input type="text" value="${esc(d.handler)}" readonly></label>
            <label class="choice"><input type="checkbox" id="f-confirm"><span>Giáo viên đã ký xác nhận giao nhận.</span></label>
            <div class="form-error" id="f-error" role="alert" hidden></div>
            <button type="button" class="btn-primary" id="btn-main">${waiting ? 'Xác nhận đã bàn giao' : 'Xác nhận đã nhận trả'}</button>
            <button type="button" class="btn-danger" id="btn-room-incident">Báo sự cố phòng</button>
            ${back}`;
    };

    function reportRoomIncident(d) {
        if (!window.Dialogs) return;
        window.Dialogs.roomIncident({
            roomName: d.room_name,
            context: d.code,
            responsible: d.handler,
            onSubmit: async (v) => {
                const { ok, data } = await api(`/api/handoffs/room/${d.id}/incident`, 'POST', {
                    category: v.category, description: v.description, action: v.action
                });
                if (!ok) throw new Error(data.message || 'Không ghi nhận được sự cố. Vui lòng thử lại.');
                banner = 'Đã ghi nhận sự cố phòng. Phiếu vẫn giữ nguyên để bạn tiếp tục xử lý.';
                await load();
            }
        });
    }

    /* ---------- Hiển thị ---------- */
    const TITLES = {
        waiting: { equipment: 'Bàn giao thiết bị', room: 'Bàn giao phòng' },
        active:  { equipment: 'Kiểm tra & nhận trả', room: 'Nhận trả phòng' },
        done:    { equipment: 'Chi tiết phiếu', room: 'Chi tiết phòng đã nhận trả' }
    };
    const SUBS = {
        waiting: 'Đối chiếu phiếu đã duyệt và xác nhận người mượn đang có mặt.',
        active: 'Ghi nhận số lượng và tình trạng thực nhận, sau đó xác nhận với người trả.',
        done: 'Phiếu đã hoàn tất, chỉ để xem lại.'
    };

    const render = (d) => {
        const title = `${d.code} · ${TITLES[d.stage][d.type]}`;
        $('d-title').textContent = title;
        $('d-sub').textContent = d.type === 'room'
            ? [d.room_name, d.full_name, d.booking_class ? 'Lớp ' + d.booking_class : ''].filter(Boolean).join(' · ')
            : SUBS[d.stage];
        document.title = title + ' - Quản trị viên';
        const crumb = document.getElementById('shell-crumb');
        if (crumb) crumb.textContent = title;

        $('d-steps').hidden = d.type === 'room';   // thiết kế phiếu phòng không có thanh tiến trình
        $('d-steps').innerHTML = d.type === 'room' ? '' : steps(d);
        $('d-info').innerHTML = d.type === 'room' ? roomLeft(d) : left(d);
        $('d-side').innerHTML = d.type === 'room' ? roomRight(d) : right(d);
        $('detail').hidden = false;
        $('d-error').hidden = true;

        const main = $('btn-main');
        if (main) main.addEventListener('click', () => submit(d, 'full'));
        const issue = $('btn-issue');
        if (issue) issue.addEventListener('click', () => submit(d, 'issue'));
        const roomIssue = $('btn-room-incident');
        if (roomIssue) roomIssue.addEventListener('click', () => reportRoomIncident(d));
    };

    const showFatal = (msg) => {
        $('detail').hidden = true;
        $('d-error-text').textContent = msg;
        $('d-error').hidden = false;
    };

    const setError = (msg, input) => {
        const box = $('f-error');
        if (!box) return;
        box.textContent = msg || '';
        box.hidden = !msg;
        document.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
        if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
    };

    /* ---------- Gửi ---------- */
    function readItems(d) {
        const items = [];
        for (const i of d.items) {
            const qtyEl = document.querySelector(`[data-qty="${i.equipment_id}"]`);
            const condEl = document.querySelector(`[data-cond="${i.equipment_id}"]`);
            if (!qtyEl) { items.push({ equipment_id: i.equipment_id, qty: 0, condition: 'ok' }); continue; } // đã nhận đủ từ trước
            const raw = qtyEl.value.trim();
            const qty = Number(raw);
            const max = Number(qtyEl.max);
            if (raw === '' || !Number.isInteger(qty) || qty < 0 || qty > max) {
                return { error: `${i.name}: nhập số lượng từ 0 đến ${max}.`, input: qtyEl };
            }
            items.push({ equipment_id: i.equipment_id, qty, condition: condEl.value });
        }
        return { items };
    }

    async function submit(d, mode) {
        if (busy) return;
        setError('');
        const waiting = d.stage === 'waiting';

        if (!$('f-confirm').checked) {
            return setError(waiting ? 'Vui lòng xác nhận người mượn đã nhận và ký xác nhận.' : 'Vui lòng xác nhận người trả đã ký xác nhận.', $('f-confirm'));
        }
        const body = { confirmed: true, note: $('f-note').value.trim() };
        if (d.type === 'room') {
            const keysEl = $('f-keys');
            const raw = keysEl.value.trim();
            const keys = Number(raw);
            const min = Number(keysEl.min), max = Number(keysEl.max);
            if (raw === '' || !Number.isInteger(keys) || keys < min || keys > max) {
                return setError(`${waiting ? 'Số chìa khóa bàn giao' : 'Số chìa khóa nhận lại'}: nhập số từ ${min} đến ${max}.`, keysEl);
            }
            body.keys = keys;
            body.condition = $('f-cond').value;
        }
        if (d.type === 'equipment') {
            if (waiting) {
                const dateEl = $('f-return-date');
                if (dateEl) {
                    if (!dateEl.value) return setError('Chọn ngày nhận lại.', dateEl);
                    if (dateEl.min && dateEl.value < dateEl.min) return setError('Ngày nhận lại không được trước ngày bàn giao.', dateEl);
                    body.return_date = dateEl.value;
                }
            }
            const r = readItems(d);
            if (r.error) return setError(r.error, r.input);
            body.items = r.items;
            if (waiting && !r.items.some((x) => x.qty > 0)) return setError('Cần giao ít nhất 1 thiết bị.');
        }
        if (!waiting) body.mode = mode;

        busy = true;
        document.querySelectorAll('#d-side button').forEach((b) => { b.disabled = true; });
        try {
            const { ok, data } = await api(`/api/handoffs/${type}/${id}/${waiting ? 'handover' : 'return'}`, 'PUT', body);
            if (!ok) {
                setError(data.message || 'Không thể ghi nhận lúc này. Vui lòng thử lại.');
                return;
            }
            banner = waiting ? (d.type === 'room' ? 'Đã bàn giao chìa khóa phòng.' : 'Đã ghi nhận bàn giao.')
                : d.type === 'room' ? (body.keys < (d.handover_keys || 1) ? 'Đã nhận trả phòng. Thiếu chìa khóa nên đã mở sự cố để theo dõi.' : 'Đã hoàn tất nhận trả phòng.')
                : data.remaining > 0 ? `Đã ghi nhận phần thực trả. Còn thiếu ${data.remaining} thiết bị; phiếu chỉ đóng khi nhận lại đủ.`
                : mode === 'issue' ? 'Đã hoàn tất nhận trả và mở sự cố cho thiết bị hỏng.'
                : 'Đã hoàn tất nhận trả.';
            await load();
        } finally {
            busy = false;
            document.querySelectorAll('#d-side button').forEach((b) => { b.disabled = false; });
        }
    }

    async function load() {
        if (!['equipment', 'room'].includes(type) || !Number.isInteger(id) || id <= 0) {
            return showFatal('Đường dẫn phiếu không hợp lệ.');
        }
        const { ok, status, data } = await api(`/api/handoffs/${type}/${id}`);
        if (!ok || !data.success) {
            return showFatal(status === 404 ? 'Không tìm thấy phiếu này.' : (data.message || 'Không tải được phiếu. Vui lòng thử lại.'));
        }
        render(data.data);
    }

    load();
})();
