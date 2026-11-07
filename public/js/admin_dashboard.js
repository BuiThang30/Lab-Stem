// Đăng nhập / tên tài khoản / đăng xuất / chuông thông báo đã do app-shell.js xử lý.
// File này chỉ lo dữ liệu riêng của trang Tổng quan.
document.addEventListener('DOMContentLoaded', async () => {
    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));

    // Trang xem / duyệt yêu cầu. Chi tiết mở theo ?type=equipment|room&id=...
    const REQUESTS_URL = '/admin/requests';

    // Nhãn + màu theo trạng thái (phiếu mượn và đặt phòng dùng chung)
    const STATUS = {
        pending:   { text: 'Chờ duyệt',    bg: 'var(--status-warning-bg)', fg: 'var(--status-warning-text)' },
        approved:  { text: 'Đã duyệt',     bg: 'var(--action-tint)',       fg: 'var(--action-text)' },
        rejected:  { text: 'Từ chối',      bg: 'var(--status-error-bg)',   fg: 'var(--status-error-text)' },
        borrowing: { text: 'Đang mượn',    bg: 'var(--action-tint)',       fg: 'var(--action-text)' },
        overdue:   { text: 'Quá hạn',      bg: 'var(--status-error-bg)',   fg: 'var(--status-error-text)' },
        returned:  { text: 'Đã trả',       bg: 'var(--action-tint)',       fg: 'var(--action-text)' },
        finished:  { text: 'Đã nhận trả',  bg: 'var(--action-tint)',       fg: 'var(--action-text)' },
        cancelled: { text: 'Đã hủy',       bg: 'var(--status-warning-bg)', fg: 'var(--status-warning-text)' }
    };

    // Thời gian sử dụng, cùng kiểu hiển thị với trang Yêu cầu: "03 – 07/11/2026" · "04/11/2026 · 07:30–09:00"
    const dmy = (ymd) => { const [y, m, d] = String(ymd || '').split('-'); return y && m && d ? `${d}/${m}/${y}` : ''; };
    function fmtWhen(r) {
        const from = r.date_from || r.expected_return_date;
        if (r.type === 'room') {
            const t = r.start_time && r.end_time ? ` · ${String(r.start_time).slice(0, 5)}–${String(r.end_time).slice(0, 5)}` : '';
            return dmy(from) + t;
        }
        if (!r.date_to || r.date_to === from) return dmy(r.date_to || from);
        if (!from) return dmy(r.date_to);
        const [fy, fm, fd] = from.split('-');
        const [ty, tm] = r.date_to.split('-');
        return fy === ty && fm === tm ? `${fd} – ${dmy(r.date_to)}` : `${dmy(from)} – ${dmy(r.date_to)}`;
    }

    // Dòng chữ nhỏ dưới thẻ thống kê (các thẻ không có id riêng nên lấy qua thẻ cha)
    const setSub = (statId, text) => {
        const el = document.getElementById(statId);
        const sub = el && el.parentElement && el.parentElement.lastElementChild;
        if (sub && sub !== el) sub.textContent = text;
    };

    try {
        const dashboardRes = await fetch('/api/admin/dashboard');

        if (dashboardRes.status === 401 || dashboardRes.status === 403) {
            window.location.href = '/login';
            return;
        }

        if (dashboardRes.ok) {
            const dashData = await dashboardRes.json();

            if (dashData.success) {
                const s = dashData.stats;
                const pad = (num) => (num < 10 && num > 0 ? '0' + num : num);

                if (s.pendingRequests > 0) {
                    document.getElementById('stat-pending').innerText = pad(s.pendingRequests);
                }

                if (s.pendingHandoffs > 0) {
                    document.getElementById('stat-handoff').innerText = pad(s.pendingHandoffs);
                }

                if (s.borrowing > 0) {
                    document.getElementById('stat-borrowing').innerText = pad(s.borrowing);
                }

                if (s.issues > 0) {
                    document.getElementById('stat-issues').innerText = pad(s.issues);
                }

                if (s.pendingBorrow !== undefined) {
                    setSub('stat-pending', `${s.pendingBorrow} thiết bị · ${s.pendingRooms} phòng`);
                    setSub('stat-borrowing', `Trong đó ${s.overdue} phiếu quá hạn`);
                    setSub('stat-issues', `${s.issues} sự cố cần kiểm tra`);
                }

                const listContainer = document.getElementById('requests-list');

                if (dashData.latestRequests && dashData.latestRequests.length > 0) {
                    listContainer.innerHTML = '';

                    dashData.latestRequests.forEach(req => {
                        const roleText = req.role === 'teacher'
                            ? 'Giáo viên'
                            : `Học sinh · ${req.class_name || ''}`;

                        const st = STATUS[req.status] || STATUS.pending;
                        const type = req.type === 'room' ? 'room' : 'equipment';
                        const kind = req.content || (type === 'room' ? 'Đặt phòng' : 'Yêu cầu thiết bị');
                        const when = fmtWhen(req);
                        const href = req.id
                            ? `${REQUESTS_URL}?type=${type}&id=${encodeURIComponent(req.id)}`
                            : REQUESTS_URL;

                        const rowHTML = `
                            <div class="table-row">
                                <div style="width: 220px;">
                                    <div style="font-weight: 500; color: var(--text-primary);">${esc(req.full_name)}</div>
                                    <div style="font-size: 12px; color: var(--text-muted); margin-top: 4px;">${esc(roleText)}</div>
                                </div>
                                <div style="width: 300px; color: var(--text-primary);">${esc(req.ticket_code)} · ${kind}</div>
                                <div style="width: 200px; color: var(--text-primary);">${esc(when)}</div>
                                <div style="width: 150px;">
                                    <span style="padding: 4px 8px; border-radius: 999px; font-size: 12px; font-weight: 500; background-color: ${st.bg}; color: ${st.fg};">
                                        ${st.text}
                                    </span>
                                </div>
                                <div style="width: 150px;">
                                    <a class="btn-secondary" href="${esc(href)}">Xem yêu cầu</a>
                                </div>
                            </div>
                        `;

                        listContainer.insertAdjacentHTML('beforeend', rowHTML);
                    });
                }
            }
        }
    } catch (apiError) {
        console.warn('API Dashboard chưa sẵn sàng. Hiển thị giao diện mặc định.');
    }
});
