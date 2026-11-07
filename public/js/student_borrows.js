/* ===== student_borrows.js — Phiếu mượn của tôi (học sinh) =====
 * GET /api/student/borrows — mọi số liệu lấy từ DB, không có dữ liệu mẫu. */
(function () {
    'use strict';
    const T = window.Teacher, { $, esc, fmtDate } = T;

    // Nhãn + hành động theo trạng thái hiển thị (display_status do server tính)
    const STATUS = {
        pending:   { label: 'Chờ duyệt',  action: 'Xem yêu cầu' },
        approved:  { label: 'Chờ nhận',   action: 'Xác nhận nhận đồ' },
        borrowing: { label: 'Đang mượn',  action: 'Xem phiếu' },
        overdue:   { label: 'Quá hạn',    action: 'Xem phiếu' },
        returned:  { label: 'Đã trả',     action: 'Xem lịch sử' },
        rejected:  { label: 'Đã từ chối', action: 'Xem lịch sử' },
        cancelled: { label: 'Đã hủy',     action: 'Xem lịch sử' }
    };
    const FILTERS = [
        { key: 'all', label: 'Tất cả', match: () => true },
        { key: 'pending', label: 'Chờ duyệt', match: b => b.display_status === 'pending' },
        { key: 'approved', label: 'Chờ nhận', match: b => b.display_status === 'approved' },
        { key: 'holding', label: 'Đang mượn', match: b => ['borrowing', 'overdue'].includes(b.display_status) },
        { key: 'history', label: 'Lịch sử', match: b => ['returned', 'rejected', 'cancelled'].includes(b.display_status) }
    ];

    let list = [], filter = 'all';

    const normalize = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
    const totalQty = b => b.items.reduce((n, i) => n + i.quantity, 0);

    // Cột "Thiết bị": 1 loại → "Tên × SL"; nhiều loại → "N loại · M thiết bị"
    const itemsText = b => !b.items.length ? '—'
        : b.items.length === 1 ? `${b.items[0].name} × ${b.items[0].quantity}`
        : `${b.items.length} loại · ${totalQty(b)} thiết bị`;

    // Dòng phụ dưới mã phiếu: ngày gắn với trạng thái hiện tại
    function caption(b) {
        switch (b.display_status) {
            case 'pending': return `Gửi ${fmtDate(b.sent_date)}`;
            case 'approved': return `Đã duyệt ${fmtDate(b.handled_date)}`;
            case 'borrowing': case 'overdue': return `Đã nhận ${fmtDate(b.handed_date)}`;
            case 'returned': return `Trả ngày ${fmtDate(b.returned_date)}`;
            case 'rejected': return `Từ chối ${fmtDate(b.handled_date)}`;
            default: return `Gửi ${fmtDate(b.sent_date)}`;
        }
    }

    // Cột "Ngày trả": đã trả → ngày thực trả; còn lại → hạn trả
    const dueDate = b => b.display_status === 'returned' && b.returned_date ? b.returned_date : b.expected_return_date;

    const badge = status => `<span class="teacher-badge ${esc(status)}">${esc((STATUS[status] || {}).label || status)}</span>`;

    function filtered() {
        const q = normalize($('borrow-search').value.trim());
        const f = FILTERS.find(x => x.key === filter);
        return list.filter(b => f.match(b)
            && (!q || normalize(`${b.ticket_code} ${b.purpose} ${b.items.map(i => i.name).join(' ')}`).includes(q)));
    }

    function renderChips() {
        $('borrow-chips').innerHTML = FILTERS.map(f =>
            `<button type="button" class="teacher-chip" data-filter="${f.key}" aria-pressed="${filter === f.key}">${esc(f.label)}</button>`).join('');
    }

    function render() {
        const rows = filtered();
        const f = FILTERS.find(x => x.key === filter);
        $('borrow-count').textContent = `${rows.length} phiếu${filter !== 'all' ? ' · Đang lọc: ' + f.label : ''}`;
        $('borrow-rows').innerHTML = rows.map(b => `
            <div class="borrow-row" role="row">
                <div class="borrow-cell" role="cell" data-label="Phiếu &amp; mục đích">
                    <strong class="borrow-title" title="${esc(b.ticket_code + ' · ' + b.purpose)}">${esc(b.ticket_code)} · ${esc(b.purpose || '—')}</strong>
                    <small>${esc(caption(b))}</small>
                </div>
                <div class="borrow-cell" role="cell" data-label="Thiết bị">
                    <span title="${esc(b.items.map(i => i.name + ' × ' + i.quantity).join(', '))}">${esc(itemsText(b))}</span>
                </div>
                <div class="borrow-cell" role="cell" data-label="Ngày trả"><span>${fmtDate(dueDate(b))}</span></div>
                <div class="borrow-cell" role="cell" data-label="Trạng thái">${badge(b.display_status)}</div>
                <div class="borrow-cell" role="cell" data-label="Thao tác">
                    <button type="button" class="btn-secondary" data-open="${b.id}">${esc((STATUS[b.display_status] || {}).action || 'Xem phiếu')}</button>
                </div>
            </div>`).join('')
            || T.empty(list.length ? 'Không có phiếu nào phù hợp với bộ lọc.' : 'Bạn chưa có phiếu mượn nào. Chọn thiết bị để tạo yêu cầu đầu tiên.');
    }

    async function load() {
        list = (await T.request('/api/student/borrows')).data;
        renderChips(); render();
        // Vừa gửi yêu cầu từ trang tạo phiếu → báo kết quả rồi gỡ tham số khỏi URL
        const sent = new URLSearchParams(location.search).get('sent');
        if (sent && /^PM-\d+$/.test(sent)) {
            T.message(`Đã gửi phiếu ${sent}. Chờ quản lý phê duyệt trước khi nhận thiết bị.`);
            history.replaceState(null, '', location.pathname);
        }
    }

    $('borrow-search').addEventListener('input', render);
    $('borrow-chips').addEventListener('click', e => {
        const b = e.target.closest('[data-filter]'); if (!b) return;
        filter = b.dataset.filter; renderChips(); render();
    });
    $('borrow-rows').addEventListener('click', e => {
        const b = e.target.closest('[data-open]'); if (!b) return;
        location.href = `/student/borrow-detail?id=${encodeURIComponent(b.dataset.open)}`;
    });
    T.load(load);
})();
