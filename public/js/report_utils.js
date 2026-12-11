/* ===== report_utils.js — nhãn và cách diễn đạt số liệu báo cáo (dùng chung cho form lập báo cáo và trang xem trước) ===== */
(function () {
    'use strict';
    const { fmtDate } = window.ReqUtil;

    const TYPE = {
        inventory: 'Kiểm kê', maintenance: 'Bảo dưỡng', stock_in: 'Nhập kho',
        stock_stats: 'Thống kê kho', movement: 'Biến động thiết bị', usage_frequency: 'Tần suất sử dụng thiết bị',
        room_usage: 'Lượt sử dụng phòng', teacher_usage: 'Lượt sử dụng của giáo viên',
        teacher_plan: 'Thống kê mượn thiết bị theo giáo viên'
    };
    // Loại báo cáo số liệu dạng bảng (data.tables) và loại không lọc theo lĩnh vực thiết bị
    const TABLE_TYPES = ['stock_stats', 'movement', 'usage_frequency', 'room_usage', 'teacher_usage', 'teacher_plan'];
    const NO_SCOPE = ['maintenance', 'room_usage', 'teacher_usage', 'teacher_plan'];
    const DOC_TITLE = {
        inventory: 'BÁO CÁO KIỂM KÊ THIẾT BỊ',
        maintenance: 'BÁO CÁO BẢO DƯỠNG THIẾT BỊ',
        stock_in: 'BÁO CÁO NHẬP KHO THIẾT BỊ',
        stock_stats: 'BÁO CÁO THỐNG KÊ THIẾT BỊ TRONG KHO',
        movement: 'BÁO CÁO BIẾN ĐỘNG THIẾT BỊ',
        usage_frequency: 'BÁO CÁO TẦN SUẤT SỬ DỤNG THIẾT BỊ',
        room_usage: 'BÁO CÁO LƯỢT SỬ DỤNG PHÒNG THỰC HÀNH STEM',
        teacher_usage: 'BÁO CÁO LƯỢT SỬ DỤNG PHÒNG VÀ THIẾT BỊ CỦA GIÁO VIÊN',
        teacher_plan: 'BÁO CÁO THỐNG KÊ MƯỢN THIẾT BỊ THEO GIÁO VIÊN'
    };
    const SECTIONS = {
        inventory: ['1. Tổng hợp kho', '2. Kết quả đối chiếu'],
        maintenance: ['1. Tổng hợp sự cố & bảo dưỡng', '2. Chi tiết xử lý'],
        stock_in: ['1. Tổng hợp nhập kho', '2. Chi tiết nhập kho'],
        stock_stats: ['1. Tổng hợp kho', '2. Số liệu chi tiết'],
        movement: ['1. Tổng hợp biến động', '2. Số liệu chi tiết'],
        usage_frequency: ['1. Tổng hợp sử dụng', '2. Số liệu chi tiết'],
        room_usage: ['1. Tổng hợp sử dụng phòng', '2. Số liệu chi tiết'],
        teacher_usage: ['1. Tổng hợp theo giáo viên', '2. Số liệu chi tiết'],
        teacher_plan: ['1. Tổng hợp theo môn và giáo viên', '2. Chi tiết từng phiếu mượn']
    };
    const STATE = { new: 'Mới báo', processing: 'Đang xử lý', resolved: 'Đã giải quyết' };

    const summaryLine = (type, s) => {
        s = s || {};
        if (type === 'inventory') return `Tổng ${s.total || 0} thiết bị · ${s.available || 0} khả dụng · ${s.borrowing || 0} đang mượn · ${s.stopped || 0} đang kiểm tra / bảo dưỡng.`;
        if (type === 'stock_stats') return `Tính đến ${fmtDate(s.as_of)}: ${s.codes || 0} mã thiết bị · tổng ${s.total || 0} · ${s.available || 0} khả dụng · ${s.borrowing || 0} đang mượn · ${s.stopped || 0} đang kiểm tra / bảo dưỡng.`;
        if (type === 'movement') return `${s.codes || 0} mã thiết bị · đầu kỳ ${s.opening || 0} · nhập thêm ${s.stock_in || 0} · cuối kỳ ${s.closing || 0} · cho mượn ${s.lent || 0} · nhận lại ${s.returned || 0} · hỏng/thiếu ${s.incidents || 0}.`;
        if (type === 'usage_frequency') return `${s.codes || 0} mã thiết bị · ${s.used || 0} mã có sử dụng · ${s.unused || 0} mã chưa sử dụng · ${s.loans || 0} lượt mượn · ${s.quantity || 0} thiết bị đã giao.`;
        if (type === 'room_usage') return `${s.sessions || 0} lượt sử dụng · ${s.periods || 0} tiết · ${s.hours || 0} giờ · ${s.rooms || 0} phòng · ${s.days || 0} ngày có sử dụng.`;
        if (type === 'teacher_usage') return `${s.teachers || 0} giáo viên · ${s.sessions || 0} lượt dùng phòng · ${s.periods || 0} tiết · ${s.loans || 0} lượt mượn thiết bị (${s.quantity || 0} thiết bị).`;
        if (type === 'teacher_plan') return s.mode === 'plan' ? `${s.label}: ${s.subjects || 0} môn · ${s.teachers || 0} giáo viên · ${s.groups || 0} dòng GV–bài–khối · ${s.expected || 0} lượt thiết bị dự kiến · ${s.confirm || 0} lượt cần xác nhận${s.missing ? ` · ${s.missing} dòng thiếu số lượng (không cộng vào tổng)` : ''}.` : `${s.label}: ${s.subjects || 0} môn · ${s.teachers || 0} giáo viên · ${s.groups || 0} phiếu mượn · ${(s.expected || 0) + (s.confirm || 0)} thiết bị (${s.confirm || 0} đang mượn, ${s.expected || 0} đã trả).`;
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
        if (TABLE_TYPES.includes(type)) {
            // Bản rút gọn dùng ở form lập báo cáo; bản đầy đủ là các bảng ở trang xem trước
            const t = (data.tables || [])[0];
            if (!t || !t.rows.length) return ['Không có số liệu trong kỳ báo cáo.'];
            return t.rows.map((r) => r.map((c, i) => (i === 0 || t.columns.length < 3 ? String(c) : `${t.columns[i]} ${c}`)).join(' · '));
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

    window.ReportUtil = { TYPE, TABLE_TYPES, NO_SCOPE, DOC_TITLE, SECTIONS, STATE, summaryLine, detailLines };
})();
