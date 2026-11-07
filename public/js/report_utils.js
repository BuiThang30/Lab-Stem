/* ===== report_utils.js — nhãn và cách diễn đạt số liệu báo cáo (dùng chung cho form lập báo cáo và trang xem trước) ===== */
(function () {
    'use strict';
    const { fmtDate } = window.ReqUtil;

    const TYPE = { inventory: 'Kiểm kê', maintenance: 'Bảo dưỡng', stock_in: 'Nhập kho' };
    const DOC_TITLE = {
        inventory: 'BÁO CÁO KIỂM KÊ THIẾT BỊ',
        maintenance: 'BÁO CÁO BẢO DƯỠNG THIẾT BỊ',
        stock_in: 'BÁO CÁO NHẬP KHO THIẾT BỊ'
    };
    const SECTIONS = {
        inventory: ['1. Tổng hợp kho', '2. Kết quả đối chiếu'],
        maintenance: ['1. Tổng hợp sự cố & bảo dưỡng', '2. Chi tiết xử lý'],
        stock_in: ['1. Tổng hợp nhập kho', '2. Chi tiết nhập kho']
    };
    const STATE = { new: 'Mới báo', processing: 'Đang xử lý', resolved: 'Đã giải quyết' };

    const summaryLine = (type, s) => {
        s = s || {};
        if (type === 'inventory') return `Tổng ${s.total || 0} thiết bị · ${s.available || 0} khả dụng · ${s.borrowing || 0} đang mượn · ${s.stopped || 0} đang kiểm tra / bảo dưỡng.`;
        if (type === 'maintenance') return `Tổng ${s.total || 0} mục · ${s.new || 0} mới báo · ${s.processing || 0} đang xử lý · ${s.resolved || 0} đã giải quyết.`;
        return `${s.entries || 0} lần nhập · ${s.quantity || 0} thiết bị · ${s.codes || 0} mã thiết bị.`;
    };

    const diffText = (counted, system) => (counted === system ? 'Không chênh lệch' : counted > system ? `Thừa ${counted - system}` : `Thiếu ${system - counted}`);

    // Các dòng chi tiết (mục 2). Kiểm kê: thiết bị lệch luôn hiện, thiết bị khớp được gộp bớt khi danh sách dài.
    const detailLines = (type, data) => {
        data = data || {};
        if (type === 'inventory') {
            const items = data.items || [];
            if (!items.length) return ['Chưa có thiết bị trong phạm vi kiểm kê.'];
            const off = (i) => i.counted !== i.system;
            const same = items.filter((i) => !off(i));
            const shownSame = items.length <= 6 ? same : same.slice(0, 3);
            const rest = same.filter((i) => !shownSame.includes(i));
            const lines = items.filter((i) => off(i) || shownSame.includes(i))
                .map((i) => `${i.name}: ${i.counted} / ${i.system} · ${diffText(i.counted, i.system)}`);
            if (rest.length) {
                const c = rest.reduce((t, i) => t + i.counted, 0);
                lines.push(`Các thiết bị còn lại (${rest.length} mã): ${c} / ${c} · Không chênh lệch`);
            }
            return lines;
        }
        if (type === 'maintenance') {
            const rows = data.rows || [];
            if (!rows.length) return ['Không phát sinh sự cố hay lịch bảo dưỡng trong kỳ báo cáo.'];
            return rows.map((r) => `${r.code} · ${r.title} · ${STATE[r.status] || r.status}${r.reported_on ? ' · ' + fmtDate(r.reported_on) : ''}`);
        }
        const rows = data.rows || [];
        if (!rows.length) return ['Không có lần nhập kho nào trong kỳ báo cáo.'];
        return rows.map((r) => `${fmtDate(r.date)} · ${r.name} (${r.code}): +${r.quantity}${r.source ? ' · ' + r.source : ''}`);
    };

    window.ReportUtil = { TYPE, DOC_TITLE, SECTIONS, STATE, summaryLine, detailLines };
})();
