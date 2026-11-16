/* ===== admin_request_detail.js — chi tiết yêu cầu mượn thiết bị / sử dụng phòng + duyệt / từ chối ===== */
(function () {
    'use strict';
    const { esc, fmtDate, fmtDateTime, fmtRange, hm, personLine, badge, api, ICON_CHECK, ICON_WARN } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);

    const params = new URLSearchParams(location.search);
    const type = params.get('type');
    const id = Number(params.get('id'));
    let current = null;
    let banner = '';

    /* ---------- Hiển thị ---------- */
    const row = (label, value) => `
        <div class="info-row">
            <span class="info-label">${esc(label)}</span>
            <span class="info-value">${esc(value)}</span>
        </div>`;

    const person = (d) => [d.full_name, personLine(d)].filter(Boolean).join(' · ');

    const infoEquipment = (d) => `
        ${badge(d.status)}
        <h2>${esc(person(d))}</h2>
        ${row('Gửi lúc', fmtDateTime(d.created_at))}
        ${row('Mục đích', d.purpose || '—')}
        ${row('Thời gian', fmtRange(d.borrow_date, d.expected_return_date))}
        <h2>Thiết bị &amp; số lượng yêu cầu</h2>
        ${d.items.map(i => `
            <div class="item-box${i.enough || d.status !== 'pending' ? '' : ' lack'}">
                <span class="item-name">${esc(i.name)}</span>
                <span class="item-meta">Yêu cầu ${i.requested} · Khả dụng ${i.available}${i.enough || d.status !== 'pending' ? '' : ' <span class="lack-text">· Không đủ số lượng</span>'}</span>
            </div>`).join('') || '<p class="item-meta">Phiếu chưa có thiết bị.</p>'}
        <div class="note-title">Ghi chú từ người mượn</div>
        <div class="note-text">${esc(d.note || 'Không có ghi chú.')}</div>`;

    const infoRoom = (d) => {
        let alert = '';
        if (d.status === 'pending') {
            alert = d.conflicts.length
                ? `<div class="alert alert-danger">${ICON_WARN}<div>
                        <div class="alert-title">Khung giờ đã có lịch được xác nhận</div>
                        <div class="alert-text">${d.conflicts.map(c => `${esc(c.full_name)} · ${hm(c.start_time)} – ${hm(c.end_time)}`).join('<br>')}</div>
                   </div></div>`
                : `<div class="alert alert-success">${ICON_CHECK}<div>
                        <div class="alert-title">Khung giờ chưa có lịch đã xác nhận</div>
                        <div class="alert-text">Kiểm tra lại thời gian ngay trước khi duyệt. Yêu cầu chờ duyệt không giữ chỗ trên lịch.</div>
                   </div></div>`;
        }
        return `
            ${badge(d.status)}
            <h2>${esc(person(d))}</h2>
            ${row('Gửi lúc', fmtDateTime(d.created_at))}
            ${row('Mục đích', d.purpose || '—')}
            ${row('Thời gian', `${fmtDate(d.usage_date)} · ${hm(d.start_time)} – ${hm(d.end_time)}`)}
            ${row('Phòng', d.room_name)}
            ${d.subject_group ? row('Tổ / nhóm chuyên môn', d.subject_group) : ''}
            ${d.attendees ? row('Số học sinh', d.attendees) : ''}
            ${row('Công bố lịch học', d.is_class_schedule ? `Có${d.class_name_booked ? ' · Lớp ' + d.class_name_booked : ''}` : 'Không')}
            ${row('Tên buổi học', d.lesson_name || '—')}
            ${row('Tài liệu đính kèm', d.attachment_name || 'Không có')}
            ${alert}
            <a class="btn-secondary as-link" href="/admin/schedule?date=${encodeURIComponent(d.usage_date)}" style="align-self:flex-start">Mở lịch phòng</a>`;
    };

    const decision = (d) => {
        if (d.status === 'pending') {
            return `
                <h2>Xét duyệt yêu cầu</h2>
                <p style="font-size:14px;line-height:20px;color:var(--text-secondary)">Duyệt chỉ xác nhận yêu cầu hợp lệ. Chưa ghi nhận giao thiết bị hoặc chìa khóa phòng.</p>
                <button type="button" class="btn-primary" id="open-approve">Duyệt yêu cầu</button>
                <button type="button" class="btn-danger" id="open-reject">Từ chối</button>
                <a class="btn-secondary as-link" href="/admin/requests">Về hàng chờ</a>`;
        }
        const rejected = d.status === 'rejected';
        const text = rejected ? d.reject_reason : d.admin_note;
        return `
            <h2>Kết quả xử lý</h2>
            ${banner ? `<div class="alert alert-success">${ICON_CHECK}<div class="alert-title">${esc(banner)}</div></div>` : ''}
            <div class="decision-result">
                ${badge(d.status)}
                ${d.handled_at ? `<span class="info-label">Xử lý lúc ${esc(fmtDateTime(d.handled_at))}</span>` : ''}
            </div>
            ${text ? `<div><div class="note-title">${rejected ? 'Lý do từ chối' : 'Ghi chú cho người mượn'}</div><div class="note-text">${esc(text)}</div></div>` : ''}
            <a class="btn-secondary as-link" href="/admin/requests">Về hàng chờ</a>`;
    };

    const render = (d) => {
        current = d;
        const title = `${d.code} · ${d.type === 'room' ? 'Yêu cầu sử dụng phòng' : 'Yêu cầu mượn thiết bị'}`;
        $('d-title').textContent = title;
        document.title = title + ' - Quản trị viên';
        const crumb = document.getElementById('shell-crumb');
        if (crumb) crumb.textContent = title;

        $('d-info').innerHTML = d.type === 'room' ? infoRoom(d) : infoEquipment(d);
        $('d-decision').innerHTML = decision(d);
        $('detail').hidden = false;

        const a = $('open-approve'), r = $('open-reject');
        if (a) a.addEventListener('click', () => Dialogs.approve({
            defaultNote: d.type === 'room'
                ? `Đến phòng ${d.room_name} để nhận theo thời gian đã đăng ký.`
                : 'Đến phòng STEM để nhận thiết bị theo thời gian đã đăng ký.',
            onSubmit: ({ note }) => decide('approve', { note })
        }));
        if (r) r.addEventListener('click', () => Dialogs.reject({
            onSubmit: ({ reason }) => decide('reject', { reason })
        }));
    };

    const showFatal = (msg) => {
        $('detail').hidden = true;
        $('d-error-text').textContent = msg;
        $('d-error').hidden = false;
    };

    async function load() {
        if (!['equipment', 'room'].includes(type) || !Number.isInteger(id) || id <= 0) {
            return showFatal('Đường dẫn yêu cầu không hợp lệ.');
        }
        const { ok, status, data } = await api(`/api/requests/${type}/${id}`);
        if (!ok || !data.success) {
            return showFatal(status === 404 ? 'Không tìm thấy yêu cầu này.' : 'Không tải được yêu cầu. Vui lòng thử lại.');
        }
        render(data.data);
    }

    /* ---------- Gửi quyết định (được gọi từ hộp thoại; throw → hiện lỗi trong hộp thoại) ---------- */
    async function decide(action, body) {
        const { ok, data } = await api(`/api/requests/${type}/${id}/${action}`, 'PUT', body);
        if (!ok) throw new Error(data.message || 'Không thể xử lý yêu cầu lúc này. Vui lòng thử lại.');
        banner = action === 'approve' ? 'Đã duyệt yêu cầu.' : 'Đã từ chối yêu cầu.';
        await load();
    }

    load();
})();
