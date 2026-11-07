/* ===== components/student-dialogs.js — 5 HỘP THOẠI DÙNG CHUNG của khu Học sinh =====
 * Cần nạp sau /js/components/dialog.js. Gắn vào window.Dialogs (cùng chỗ với dialogs.js của admin).
 * onSubmit / onView có thể async: chạy xong → modal tự đóng · throw new Error('…') → hiện lỗi trong modal · return false → giữ modal.
 *
 *  Dialogs.reportEquipmentIncident({ code, items, equipmentId, withFile, onSubmit })
 *        Báo sự cố thiết bị        items = [{ equipment_id, name, code, quantity, delivered_qty }]
 *        → values: equipment_id, quantity, description, file (khi withFile ≠ false)
 *  Dialogs.writePost({ topics, topic, withFile, onSubmit })
 *        Viết bài trên diễn đàn    topics = ['Lập trình & cảm biến', …]  → values: topic, title, body, file
 *  Dialogs.cancelBorrow({ code, title, onSubmit })
 *        Hủy yêu cầu mượn?         → values: reason (không bắt buộc)
 *  Dialogs.borrowSent({ code, onView })
 *        Đã gửi yêu cầu mượn       onView = bấm "Xem phiếu vừa gửi" (bỏ qua = không hiện nút)
 *  Dialogs.saved({ title, text })
 *        Đã lưu thông tin          (chỉ có nút Đóng)
 */
(function () {
    'use strict';
    const D = window.Dialog;
    if (!D) { console.error('[student-dialogs] Cần nạp /js/components/dialog.js trước.'); return; }
    const Dialogs = window.Dialogs = window.Dialogs || {};

    const join = (...p) => p.filter(Boolean).join(' · ');
    const FILE = (label = 'Tệp đính kèm') => ({
        type: 'file', name: 'file', label, hint: 'PDF, Word, Excel, PowerPoint', maxSize: 5 * 1024 * 1024,
        accept: ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
            'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
        errorMessage: 'Chọn tệp PDF, Word, Excel hoặc PowerPoint, tối đa 5 MB.'
    });

    /* ---------- 1. Báo sự cố thiết bị ---------- */
    Dialogs.reportEquipmentIncident = ({ code = '', items = [], equipmentId, withFile = true, onSubmit } = {}) => {
        const options = items.map(i => ({ value: String(i.equipment_id), label: join(i.name, i.code) }));
        const limit = id => { const it = items.find(i => String(i.equipment_id) === String(id)); return it ? (it.delivered_qty || it.quantity || 1) : 1; };
        return D.open({
            title: 'Báo sự cố thiết bị',
            subtitle: 'Báo ngay khi phát hiện thiết bị không hoạt động hoặc có nguy cơ mất an toàn.',
            size: 'xxl',
            fields: [
                { type: 'text', name: 'ticket', label: 'Phiếu mượn', value: code, readonly: true },
                { type: 'select', name: 'equipment_id', label: 'Thiết bị gặp sự cố', required: true, options,
                    value: String(equipmentId ?? (options[0] && options[0].value) ?? '') },
                { type: 'number', name: 'quantity', label: 'Số lượng gặp sự cố', required: true, min: 1, integer: true, value: 1,
                    validate: (v, all) => (v > limit(all.equipment_id) ? `Số lượng tối đa là ${limit(all.equipment_id)}.` : '') },
                { type: 'textarea', name: 'description', label: 'Mô tả sự cố', required: true, maxlength: 2000, rows: 5,
                    placeholder: 'Ví dụ: Bo mạch không được máy tính nhận diện khi kết nối qua cổng USB.' },
                { type: 'note', small: true, text: 'Ngừng sử dụng thiết bị nếu có dấu hiệu bất thường và liên hệ quản lý phòng STEM.' },
                ...(withFile ? [FILE()] : [])
            ],
            cancelLabel: 'Đóng', submit: { label: 'Gửi báo cáo' }, onSubmit
        });
    };

    /* ---------- 2. Viết bài trên diễn đàn ---------- */
    Dialogs.writePost = ({ topics = [], topic = '', withFile = true, onSubmit } = {}) => D.open({
        title: 'Viết bài trên diễn đàn',
        subtitle: 'Chia sẻ câu hỏi, kinh nghiệm hoặc dự án STEM với mọi người.',
        size: 'xxl',
        fields: [
            { type: 'select', name: 'topic', label: 'Chủ đề', required: true, value: topic, placeholder: 'Chọn chủ đề',
                options: topics.map(t => ({ value: t, label: t })) },
            { type: 'text', name: 'title', label: 'Tiêu đề', required: true, maxlength: 200, placeholder: 'Nhập tiêu đề' },
            { type: 'textarea', name: 'body', label: 'Nội dung', required: true, maxlength: 5000, rows: 6, placeholder: 'Nhập nội dung' },
            ...(withFile ? [FILE()] : []),
            { type: 'note', small: true, text: 'Đăng bài với nội dung rõ ràng, tôn trọng cộng đồng và không chia sẻ thông tin cá nhân.' }
        ],
        cancelLabel: 'Đóng', submit: { label: 'Đăng bài' }, onSubmit
    });

    /* ---------- 3. Hủy yêu cầu mượn ---------- */
    Dialogs.cancelBorrow = ({ code = '', title = '', onSubmit } = {}) => D.open({
        title: 'Hủy yêu cầu mượn?',
        subtitle: join(code, title),
        size: 'md',
        text: 'Yêu cầu chưa được bàn giao sẽ chuyển sang đã hủy. Bạn có thể tạo phiếu mới khi cần.',
        fields: [{ type: 'textarea', name: 'reason', label: 'Lý do hủy (không bắt buộc)', placeholder: 'Nhập lý do hủy (không bắt buộc)', maxlength: 500, rows: 4 }],
        cancelLabel: 'Đóng', submit: { label: 'Hủy yêu cầu', variant: 'danger' }, onSubmit
    });

    /* ---------- 4. Đã gửi yêu cầu mượn ---------- */
    Dialogs.borrowSent = ({ code = '', onView } = {}) => D.open({
        title: 'Đã gửi yêu cầu mượn',
        subtitle: join(code, 'Chờ quản lý xét duyệt'),
        size: 'md',
        fields: [
            { type: 'badge', text: 'Chờ duyệt', variant: 'warning' },
            { type: 'note', text: 'Bạn sẽ nhận thông báo khi có kết quả. Hãy đợi xác nhận được duyệt trước khi đến nhận thiết bị.' }
        ],
        cancelLabel: 'Đóng',
        ...(onView ? { submit: { label: 'Xem phiếu vừa gửi' }, onSubmit: onView } : {})
    });

    /* ---------- 5. Đã lưu thông tin ---------- */
    Dialogs.saved = ({ title = 'Đã lưu thông tin', text = 'Thao tác đã được ghi nhận. Bạn có thể đóng hộp thoại và tiếp tục sử dụng.' } = {}) => D.open({
        title, size: 'sm', text, fields: [], cancelLabel: 'Đóng'
    });
})();
