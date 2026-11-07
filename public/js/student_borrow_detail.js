/* ===== student_borrow_detail.js — Chi tiết phiếu mượn (học sinh) =====
 * GET /api/student/borrows/:id · POST /api/student/borrows/:id/issues
 * 4 bước: Gửi yêu cầu → Được phê duyệt → Nhận thiết bị → Hoàn tất trả.
 * Giao diện đổi theo display_status: pending · approved · borrowing · overdue · returned · rejected · cancelled. */
(function () {
    'use strict';
    const T = window.Teacher, { $, esc, fmtDate } = T;

    const ICON = {
        done: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 3 3 5-6"/>',
        clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
        fail: '<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>',
        warn: '<path d="M12 3 2.5 20h19z"/><path d="M12 10v4M12 17h.01"/>',
        arrow: '<path d="m9 6 6 6-6 6"/>'
    };
    const svg = (name, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;

    const STEPS = ['Gửi yêu cầu', 'Được phê duyệt', 'Nhận thiết bị', 'Hoàn tất trả'];
    const LABEL = { pending: 'Chờ duyệt', approved: 'Chờ nhận', borrowing: 'Đang mượn', overdue: 'Quá hạn',
        returned: 'Đã trả', rejected: 'Đã từ chối', cancelled: 'Đã hủy' };

    /* Trạng thái từng bước: done · current · todo · fail */
    const PROGRESS = {
        pending:   ['done', 'current', 'todo', 'todo'],
        approved:  ['done', 'done', 'current', 'todo'],
        borrowing: ['done', 'done', 'current', 'todo'],
        overdue:   ['done', 'done', 'current', 'todo'],
        returned:  ['done', 'done', 'done', 'done'],
        rejected:  ['done', 'fail', 'todo', 'todo'],
        cancelled: ['done', 'todo', 'todo', 'todo']
    };
    // Dòng phụ dưới tên bước (theo thiết kế: phiếu đang mượn vẫn dừng ở bước "Nhận thiết bị" cho tới khi quản lý nhận trả)
    const STEP_NOTE = {
        pending:   ['Đã hoàn tất', 'Bước hiện tại', 'Chưa thực hiện', 'Chưa thực hiện'],
        approved:  ['Đã hoàn tất', 'Đã hoàn tất', 'Bước hiện tại', 'Chưa thực hiện'],
        borrowing: ['Đã hoàn tất', 'Đã hoàn tất', 'Bước hiện tại', 'Chưa thực hiện'],
        overdue:   ['Đã hoàn tất', 'Đã hoàn tất', 'Bước hiện tại', 'Chưa thực hiện'],
        returned:  ['Đã hoàn tất', 'Đã hoàn tất', 'Đã hoàn tất', 'Đã hoàn tất'],
        rejected:  ['Đã hoàn tất', 'Bị từ chối', 'Dừng', 'Dừng'],
        cancelled: ['Đã hoàn tất', 'Đã hủy', 'Dừng', 'Dừng']
    };

    let loan = null;
    const id = Number(new URLSearchParams(location.search).get('id'));

    const row = (label, value) => `<div class="loan-row"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
    const rowHTML = (label, html) => `<div class="loan-row"><dt>${esc(label)}</dt><dd>${html}</dd></div>`;
    const firstName = n => n || 'Quản lý';

    function renderProgress(s) {
        const states = PROGRESS[s];
        $('loan-progress').innerHTML = STEPS.map((name, i) => {
            const st = states[i];
            const icon = st === 'done' ? 'done' : st === 'fail' ? 'fail' : 'clock';
            return `${i ? `<li class="loan-arrow" aria-hidden="true">${svg('arrow', 16)}</li>` : ''}
                <li class="loan-step ${st}"${st === 'current' ? ' aria-current="step"' : ''}>
                    <span class="loan-step-name">${svg(icon)}${esc(name)}</span>
                    <small>${esc(STEP_NOTE[s][i])}</small>
                </li>`;
        }).join('');
    }

    function alertOf(b) {
        const s = b.display_status;
        switch (s) {
            case 'pending': return { tone: 'warning', icon: 'clock', title: 'Yêu cầu đang chờ duyệt',
                text: 'Quản lý sẽ xét duyệt yêu cầu của bạn. Bạn sẽ nhận thông báo khi có kết quả.' };
            case 'approved': return { tone: 'success', icon: 'done', title: 'Yêu cầu đã được duyệt',
                text: `Đến ${b.room_name} và xuất trình mã phiếu này. Chỉ quản lý được xác nhận đã bàn giao.` };
            case 'borrowing': return { tone: 'success', icon: 'done', title: 'Bạn đang mượn thiết bị',
                text: 'Giữ gìn thiết bị trong thời gian mượn. Nếu phát hiện hỏng hóc, báo ngay cho quản lý.' };
            case 'overdue': return { tone: 'error', icon: 'warn', title: `Phiếu quá hạn ${b.days_overdue} ngày`,
                text: 'Hãy mang thiết bị tới phòng STEM để quản lý nhận trả càng sớm càng tốt. Bạn chưa thể mượn thêm khi còn phiếu quá hạn.' };
            case 'returned': return { tone: 'success', icon: 'done', title: 'Đã hoàn tất trả thiết bị',
                text: 'Quản lý đã kiểm tra và xác nhận nhận trả. Phiếu được lưu trong lịch sử.' };
            case 'rejected': return { tone: 'error', icon: 'fail', title: 'Yêu cầu bị từ chối',
                text: b.reject_reason || 'Quản lý chưa nêu lý do. Hãy liên hệ giáo viên quản lý nếu cần hỗ trợ.' };
            default: return { tone: 'neutral', icon: 'fail', title: 'Phiếu đã bị hủy', text: 'Phiếu này không còn hiệu lực.' };
        }
    }

    function infoRows(b) {
        const s = b.display_status;
        // handed_at đã là giờ VN (YYYY-MM-DD HH:MM) → hiển thị trực tiếp, không đổi múi giờ
        const vn = str => { const [d, t] = String(str).split(' '); return `${fmtDate(d)}${t ? ' · ' + t : ''}`; };
        const rows = [
            row('Người mượn', `${b.borrower_name}${b.class_name ? ' · ' + b.class_name : ''}`),
            row('Mã phiếu', b.ticket_code),
            row('Mục đích', b.purpose || '—')
        ];
        if (b.note) rows.push(row('Mô tả nhu cầu', b.note));
        rows.push(row('Ngày gửi', fmtDate(b.sent_date) || '—'));
        rows.push(row('Ngày nhận', b.handed_at ? vn(b.handed_at)
            : (b.borrow_date ? (s === 'approved' || s === 'pending' ? 'Dự kiến ' : '') + fmtDate(b.borrow_date) : '—')));
        rows.push(row('Hạn trả', fmtDate(b.expected_return_date) || '—'));
        return { rows: rows.join(''), vn };
    }

    function render() {
        const b = loan, s = b.display_status;
        document.title = `${b.ticket_code} - Chi tiết phiếu mượn`;
        $('shell-crumb').textContent = `${b.ticket_code} · ${alertOf(b).title}`;
        $('loan-title').textContent = `${b.ticket_code} · ${alertOf(b).title}`;
        $('loan-subtitle').textContent = [b.borrower_name, b.class_name && `Lớp ${b.class_name}`, b.purpose].filter(Boolean).join(' · ');

        renderProgress(s);
        const a = alertOf(b);
        $('loan-alert').className = `loan-alert ${a.tone}`;
        $('loan-alert').innerHTML = `${svg(a.icon)}<div><strong>${esc(a.title)}</strong><p>${esc(a.text)}</p></div>`;

        const { rows, vn } = infoRows(b);
        $('loan-info').innerHTML = rows;
        $('loan-items').innerHTML = b.items.map(i => {
            const parts = [`Số lượng ${i.quantity}`];
            if (i.delivered_qty != null && i.delivered_qty !== i.quantity) parts.push(`đã nhận ${i.delivered_qty}`);
            if (s !== 'returned' && i.returned_qty > 0) parts.push(`đã trả ${i.returned_qty}`);
            return row(i.name, parts.join(' · '));
        }).join('') || '<p class="teacher-empty">Phiếu chưa có thiết bị.</p>';

        const extra = [];
        if (b.admin_note && s !== 'rejected') extra.push(row('Phản hồi quản lý', b.admin_note));
        if (b.handover_note) extra.push(row('Ghi chú bàn giao', b.handover_note));
        if (s === 'cancelled') extra.push(row('Lý do hủy', b.cancel_reason || 'Không nêu lý do'));
        if (s === 'returned') {
            extra.push(row('Quản lý xác nhận', `${firstName(b.returned_by_name)}${b.returned_at ? ' · ' + vn(b.returned_at) : ''}`));
            if (b.return_note) extra.push(row('Ghi chú nhận trả', b.return_note));
        }
        $('loan-extra').innerHTML = extra.join('');

        renderSide(b);
    }

    function renderSide(b) {
        const s = b.display_status;
        const back = '<a class="btn-secondary" href="/student/borrows">Về danh sách phiếu</a>';
        const cancel = '<button type="button" class="btn-secondary loan-cancel" id="cancel-loan">Hủy yêu cầu</button>';
        let html;
        if (s === 'approved') {
            html = `<span class="teacher-badge approved">Đã duyệt · Chờ nhận</span>
                <p class="loan-code">${esc(b.ticket_code)}</p>
                <p class="loan-text">Xuất trình mã phiếu và tài khoản học sinh khi tới nhận thiết bị.</p>
                <p class="loan-place">${esc(b.room_name)}<br>Người phụ trách: ${esc(firstName(b.handled_by_name))}</p>${back}${cancel}`;
        } else if (s === 'borrowing' || s === 'overdue') {
            html = `<h2 class="borrow-section-title">Trả thiết bị tại phòng STEM</h2>
                <p class="loan-text">Quản lý kiểm tra thiết bị và ghi nhận nhận trả trên hệ thống.</p>
                <button type="button" class="btn-danger" id="report-issue">Báo sự cố thiết bị</button>${back}`;
        } else if (s === 'returned') {
            html = `<span class="teacher-badge returned">Đã trả</span>
                <p class="loan-text">Thiết bị được ghi nhận đầy đủ. Cảm ơn bạn đã sử dụng và hoàn trả đúng quy trình.</p>${back}`;
        } else if (s === 'pending') {
            html = `<span class="teacher-badge pending">Chờ duyệt</span>
                <p class="loan-text">Yêu cầu đang chờ quản lý xét duyệt. Bạn sẽ nhận thông báo khi có kết quả.</p>${back}${cancel}`;
        } else {
            html = `<span class="teacher-badge ${s}">${esc(LABEL[s])}</span>
                <p class="loan-text">${s === 'rejected' ? 'Bạn có thể tạo yêu cầu mới với thiết bị khác hoặc thời gian khác.' : 'Phiếu đã được lưu trong lịch sử.'}</p>
                <a class="btn-primary" href="/student/equipment">Mượn thiết bị</a>${back}`;
        }
        $('loan-side').innerHTML = html;
    }

    function reportIssue() {
        const b = loan;
        Dialogs.reportIssue({
            ticketCode: b.ticket_code,
            items: b.items.map(i => ({ value: i.equipment_id, label: `${i.name} · ${i.code}`, max: i.delivered_qty != null ? i.delivered_qty : i.quantity })),
            onSubmit: async v => {
                const r = await T.request(`/api/student/borrows/${b.id}/issues`, 'POST', {
                    equipment_id: Number(v.equipment_id), quantity: Number(v.quantity), note: v.note, attachment: v.attachment });
                T.message(`Đã gửi báo cáo sự cố ${r.data.code}. Quản lý sẽ liên hệ bạn sớm.`);
                window.scrollTo({ top: 0, behavior: 'smooth' });
            }
        });
    }

    function cancelLoan() {
        const b = loan;
        Dialogs.cancelLoan({
            ticketCode: b.ticket_code, purpose: b.purpose,
            onSubmit: async v => {
                await T.request(`/api/student/borrows/${b.id}/cancel`, 'POST', { reason: v.reason });
                loan = (await T.request(`/api/student/borrows/${b.id}`)).data;
                render();
                T.message(`Đã hủy phiếu ${b.ticket_code}.`);
                window.scrollTo({ top: 0, behavior: 'smooth' });
            }
        });
    }

    async function load() {
        if (!Number.isInteger(id) || id <= 0) throw new Error('Không tìm thấy phiếu mượn. Hãy mở phiếu từ danh sách phiếu mượn.');
        loan = (await T.request(`/api/student/borrows/${id}`)).data;
        render();
        $('loan-body').hidden = false;
    }

    $('loan-side').addEventListener('click', e => {
        if (e.target.closest('#report-issue')) reportIssue();
        else if (e.target.closest('#cancel-loan')) cancelLoan();
    });
    T.load(load);
})();
