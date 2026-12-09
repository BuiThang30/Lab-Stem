/* ===== components/dialogs.js — CÁC HỘP THOẠI CÓ SẴN (preset) của khu Quản trị viên =====
 * Cần nạp sau /js/components/dialog.js.
 *
 * Mọi preset nhận 1 object tham số, trả về { close, setError, ... }.
 * Hàm onSubmit / onConfirm có thể async:
 *   - chạy xong  → modal tự đóng
 *   - throw new Error('...') → hiện lỗi ngay trong modal, giữ nguyên để sửa
 *   - return false → giữ modal mở (không báo lỗi)
 *
 *  Dialogs.approve({ defaultNote, onSubmit })                     Duyệt yêu cầu            → values.note
 *  Dialogs.reject({ onSubmit })                                   Từ chối yêu cầu          → values.reason
 *  Dialogs.handoverConfirm({ onSubmit })                          Xác nhận đã bàn giao
 *  Dialogs.returnConfirm({ defaultNote, onSubmit })               Xác nhận đã nhận trả     → values.note
 *  Dialogs.incidentProcess({ code, equipmentName, status, stoppedCount, maxStopped, result, nextCheck, showStopped, onSubmit })  Xử lý sự cố / bảo dưỡng → status, stopped_count, result, next_check
 *  Dialogs.roomIncident({ roomName, context, responsible, ... })  Báo sự cố phòng
 *  Dialogs.accountCreated({ fullName, roleText, username, password })   Đã tạo tài khoản
 *  Dialogs.accountManage({ fullName, code, user, classOptions, ... })    Quản lý tài khoản
 *  Dialogs.passwordReset({ fullName, username, emailAvailable, onSubmit })  Cấp lại mật khẩu → values.method / values.password
 *  Dialogs.passwordResetDone({ fullName, username, password })    Đã cấp lại mật khẩu
 *  Dialogs.deleteAccount({ fullName, username, statusText, onSubmit })   Xóa tài khoản     → values.reason
 *  Dialogs.hidePost({ onSubmit })                                 Ẩn bài viết              → values.reason
 *  Dialogs.deletePost({ onSubmit })                               Xóa bài viết             → values.reason
 *  Dialogs.keepPost({ onSubmit })                                 Giữ bài viết (bỏ qua báo cáo) → values.reason
 *  Dialogs.restorePost({ onSubmit })                              Hiện lại bài đã ẩn       → values.reason
 *  Dialogs.deleteAccount({ ..., openLoans:true })                 Xóa tài khoản (bị khoá vì còn phiếu mượn)
 *  Dialogs.editEquipment({ code, name, location, description, specs, onSubmit })  Chỉnh sửa thiết bị → name, location, description, specs
 *  Dialogs.bulkCreateConfirm({ batchCode, fileName, students, teachers, errors, existing, onSubmit })  Xác nhận tạo tài khoản hàng loạt
 *  Dialogs.accountList({ batchCode, accounts:[{full_name,code,username,password}], onDownload })       Danh sách cấp tài khoản
 *  Dialogs.accountTemplate({ onDownload | downloadHref })         Mẫu bảng tính tài khoản
 *  Dialogs.randomPassword()                                       Tạo mật khẩu tạm dạng STEM-7K2M9
 *
 *  Dùng chung cho học sinh / giáo viên (có thể đính kèm tệp PDF, Word, Excel, PowerPoint ≤ 5 MB):
 *  Dialogs.reportIssue({ ticketCode, items:[{value,label,max}], onSubmit })   Báo sự cố thiết bị → values.equipment_id / quantity / note / attachment
 *  Dialogs.writePost({ topics, onSubmit })                        Viết bài trên diễn đàn   → values.topic / title / body / link_url / attachment
 *  Dialogs.cancelLoan({ ticketCode, purpose, onSubmit })           Hủy yêu cầu mượn?       → values.reason (không bắt buộc)
 *  Dialogs.requestSent({ ticketCode, onView, onClose })            Đã gửi yêu cầu mượn (chờ duyệt) · nút "Xem phiếu vừa gửi"
 *  Dialogs.saved({ title, text, onClose })                         Đã lưu thông tin (chỉ có nút Đóng)
 *  Dialogs.filePayload(file)                                      File → { name, data(base64) } để gửi JSON (null nếu không có tệp)
 */
(function () {
    'use strict';
    const D = window.Dialog;
    if (!D) { console.error('[dialogs] Cần nạp /js/components/dialog.js trước.'); return; }

    const join = (...parts) => parts.filter(Boolean).join(' · ');
    const Dialogs = {};

    /* ---------- Yêu cầu: duyệt / từ chối ---------- */
    Dialogs.approve = ({ defaultNote = '', onSubmit } = {}) => D.open({
        title: 'Duyệt yêu cầu?',
        subtitle: 'Đối chiếu khả dụng và thời gian trước khi xác nhận.',
        text: 'Người yêu cầu sẽ nhận thông báo được duyệt. Thiết bị hoặc chìa khóa chỉ được ghi nhận đã giao khi bạn xác nhận tại bước bàn giao.',
        size: 'md',
        fields: [{ type: 'textarea', name: 'note', label: 'Ghi chú cho người mượn', placeholder: 'Nhập ghi chú…', value: defaultNote, maxlength: 500 }],
        submit: { label: 'Duyệt yêu cầu' },
        onSubmit
    });

    Dialogs.reject = ({ onSubmit } = {}) => D.open({
        title: 'Từ chối yêu cầu',
        subtitle: 'Người yêu cầu sẽ nhận được lý do từ chối.',
        size: 'md',
        fields: [{ type: 'textarea', name: 'reason', label: 'Lý do từ chối', placeholder: 'Nhập lý do từ chối', required: true, maxlength: 500 }],
        submit: { label: 'Xác nhận từ chối', variant: 'danger' },
        onSubmit
    });

    /* ---------- Bàn giao & nhận trả ---------- */
    Dialogs.handoverConfirm = ({ onSubmit } = {}) => D.open({
        title: 'Xác nhận đã bàn giao?',
        subtitle: 'Chỉ xác nhận sau khi giao nhận thực tế và hoàn tất ký nhận.',
        text: 'Phiếu chuyển sang đang mượn. Hệ thống ghi nhận người phụ trách và thời điểm bàn giao.',
        size: 'md',
        fields: [{ type: 'checkbox', name: 'confirmed', label: 'Đã giao đủ và người mượn đã ký nhận.', required: true,
                   requiredMessage: 'Vui lòng xác nhận đã giao đủ và người mượn đã ký nhận.' }],
        submit: { label: 'Xác nhận bàn giao' },
        onSubmit
    });

    Dialogs.returnConfirm = ({ defaultNote = 'Đã nhận đầy đủ thiết bị và phụ kiện.', onSubmit } = {}) => D.open({
        title: 'Xác nhận đã nhận trả?',
        subtitle: 'Chỉ hoàn tất phiếu khi đã nhận đủ và đối chiếu tình trạng.',
        text: 'Thiết bị đã được kiểm tra; số lượng thực nhận khớp với phiếu. Phiếu chuyển sang đã trả và người mượn nhận thông báo.',
        size: 'lg',
        fields: [{ type: 'textarea', name: 'note', label: 'Ghi chú nhận trả', placeholder: 'Nhập ghi chú nhận trả', value: defaultNote, maxlength: 500 }],
        submit: { label: 'Hoàn tất nhận trả' },
        onSubmit
    });

    /* ---------- Sự cố & bảo dưỡng ---------- */
    Dialogs.incidentProcess = ({
        code, equipmentName, status = 'processing', stoppedCount = 0, maxStopped, nextCheck = '', result = '', showStopped = true,
        statusOptions = [
            { value: 'new', label: 'Chờ xử lý' },
            { value: 'processing', label: 'Đang xử lý' },
            { value: 'resolved', label: 'Đã xử lý' }
        ],
        onSubmit
    } = {}) => D.open({
        title: 'Xử lý sự cố / bảo dưỡng',
        subtitle: 'Ghi nhận kết quả kiểm tra trước khi cập nhật khả dụng của thiết bị.',
        size: 'xxl',
        fields: [
            { type: 'text', name: 'incident', label: 'Mã sự cố', value: join(code, equipmentName), readonly: true },
            { type: 'select', name: 'status', label: 'Trạng thái xử lý', value: status, options: statusOptions },
            ...(showStopped ? [{ type: 'number', name: 'stopped_count', label: 'Số thiết bị ngừng cho mượn', value: stoppedCount, min: 0, max: maxStopped, integer: true }] : []),
            { type: 'textarea', name: 'result', label: 'Kết quả kiểm tra / hướng xử lý', placeholder: 'Nhập kết quả kiểm tra / hướng xử lý', value: result, required: true, maxlength: 1000 },
            { type: 'date', name: 'next_check', label: 'Lịch kiểm tra tiếp theo', value: nextCheck }
        ],
        hint: 'Chỉ đưa thiết bị trở lại khả dụng sau khi xác nhận đã xử lý và kiểm tra hoạt động.',
        hintSmall: true,
        submit: { label: 'Lưu xử lý' },
        onSubmit
    });

    Dialogs.roomIncident = ({
        roomName, context, responsible = '',
        categories = ['Thiết bị trong phòng', 'Bàn ghế / nội thất', 'Điện / mạng', 'Vệ sinh / môi trường', 'Khác'],
        defaultAction = 'Tạm ngừng sử dụng hạng mục và thông báo người phụ trách.',
        onSubmit
    } = {}) => D.open({
        title: 'Báo sự cố phòng',
        subtitle: join(roomName, context),
        size: 'xxl',
        fields: [
            { type: 'text', name: 'responsible', label: 'Người phụ trách', value: responsible, readonly: true },
            { type: 'select', name: 'category', label: 'Hạng mục gặp sự cố', required: true, value: categories[0], options: categories.map((c) => ({ value: c, label: c })) },
            { type: 'textarea', name: 'description', label: 'Mô tả tình trạng', placeholder: 'Nhập nội dung…', required: true, maxlength: 1000 },
            { type: 'textarea', name: 'action', label: 'Hướng xử lý trước mắt', value: defaultAction, maxlength: 1000 }
        ],
        submit: { label: 'Ghi nhận sự cố' },
        onSubmit
    });

    /* ---------- Tài khoản ---------- */
    Dialogs.accountCreated = ({ fullName, roleText, username, password, listHref = '/admin/accounts', audience = 'người dùng' } = {}) => D.open({
        title: 'Đã tạo tài khoản',
        subtitle: join(fullName, roleText),
        size: 'lg',
        fields: [
            { type: 'text', name: 'username', label: 'Tên đăng nhập', value: username, readonly: true },
            { type: 'text', name: 'password', label: 'Mật khẩu tạm thời', value: password, readonly: true }
        ],
        hint: `Cung cấp thông tin này trực tiếp cho đúng ${audience}. Người dùng phải đổi mật khẩu ở lần đăng nhập đầu tiên.`,
        submit: { label: 'Về danh sách tài khoản', href: listHref }
    });

    Dialogs.passwordResetDone = ({ fullName, username, password } = {}) => D.open({
        title: 'Đã cấp lại mật khẩu',
        subtitle: join(fullName, username),
        size: 'lg',
        fields: [
            { type: 'text', name: 'username', label: 'Tên đăng nhập', value: username, readonly: true },
            { type: 'text', name: 'password', label: 'Mật khẩu tạm thời', value: password, readonly: true }
        ],
        hint: 'Mật khẩu cũ đã hết hiệu lực. Cung cấp mật khẩu mới cho người dùng và yêu cầu đổi ngay sau khi đăng nhập.'
    });

    Dialogs.passwordReset = ({ fullName, username, emailAvailable = true, onSubmit } = {}) => D.open({
        title: 'Cấp lại mật khẩu',
        subtitle: join(fullName, username),
        size: 'lg',
        fields: [
            { type: 'radio', name: 'method', label: 'Hình thức cấp mật khẩu', value: 'generate', options: [
                { value: 'generate', label: 'Tạo mật khẩu và hiển thị trực tiếp' },
                { value: 'manual', label: 'Quản trị viên đặt mật khẩu' },
                { value: 'email', label: emailAvailable ? 'Gửi thông tin qua email' : 'Gửi thông tin qua email (tài khoản chưa có email)', disabled: !emailAvailable }
            ] },
            // Chỉ hiện khi chọn "Quản trị viên đặt mật khẩu"
            { type: 'password', name: 'password', label: 'Mật khẩu mới', required: true, minLength: 8, maxlength: 72,
              autocomplete: 'new-password', showIf: { name: 'method', value: 'manual' } }
        ],
        hint: 'Mật khẩu cũ sẽ hết hiệu lực. Người dùng phải đổi mật khẩu được cấp sau khi đăng nhập.',
        submit: { label: 'Cấp lại mật khẩu' },
        onSubmit
    });

    Dialogs.accountManage = ({
        fullName, code, user = {}, classOptions = [], onSubmit, onResetPassword, onDelete
    } = {}) => {
        const classes = classOptions.slice();
        if (user.class_name && !classes.includes(user.class_name)) classes.unshift(user.class_name);

        const row = [];
        if (classes.length) row.push({ type: 'select', name: 'class_name', label: 'Lớp', value: user.class_name || '', options: classes.map((c) => ({ value: c, label: c })) });
        row.push({ type: 'select', name: 'status', label: 'Trạng thái', value: user.status || 'active',
                   options: [{ value: 'active', label: 'Hoạt động' }, { value: 'inactive', label: 'Ngừng hoạt động' }] });

        const extraActions = [];
        if (onResetPassword) extraActions.push({ label: 'Cấp lại mật khẩu', variant: 'secondary', closeFirst: true, onClick: onResetPassword });
        if (onDelete) extraActions.push({ label: 'Xóa tài khoản', variant: 'danger', closeFirst: true, onClick: onDelete });

        return D.open({
            title: 'Quản lý tài khoản',
            subtitle: join(fullName, code),
            size: 'xl',
            fields: [
                { type: 'text', name: 'full_name', label: 'Họ và tên', value: user.full_name, required: true, maxlength: 100 },
                { type: 'row', fields: row },
                { type: 'row', fields: [
                    { type: 'email', name: 'email', label: 'Email', value: user.email, maxlength: 120 },
                    { type: 'text', name: 'phone', label: 'Số điện thoại', value: user.phone, maxlength: 20, placeholder: 'Nhập số điện thoại' }
                ] },
                { type: 'file', name: 'id_photo', label: 'Ảnh thẻ do nhà trường quản lý',
                  accept: ['image/jpeg', 'image/png'], maxSize: 5 * 1024 * 1024,
                  hint: 'Ảnh thẻ JPG, PNG · Tối đa 5 MB',
                  errorMessage: 'Ảnh thẻ phải là JPG hoặc PNG, tối đa 5 MB.' }
            ],
            extraActions,
            submit: { label: 'Lưu thay đổi' },
            onSubmit
        });
    };

    // openLoans = true → tài khoản còn phiếu mượn chưa hoàn tất: nút xóa bị khoá, chỉ để đọc.
    Dialogs.deleteAccount = ({ fullName, username, statusText, openLoans = false, onSubmit } = {}) => {
        if (openLoans) {
            return D.open({
                title: `Xóa tài khoản ${fullName}?`,
                subtitle: 'Kiểm tra nghĩa vụ mượn trả trước khi xóa.',
                text: 'Tài khoản này đang có phiếu mượn chưa hoàn tất. Cần xử lý các phiếu còn mở trước khi xóa. Bạn có thể chuyển sang ngừng hoạt động để chặn đăng nhập.',
                size: 'md',
                submit: { label: 'Xóa tài khoản', variant: 'danger', disabled: true }
            });
        }
        return D.open({
            title: `Xóa tài khoản ${fullName}?`,
            subtitle: join(username, statusText),
            text: 'Tài khoản không còn phiếu mượn đang mở. Sau khi xóa, người dùng không thể đăng nhập bằng tài khoản này. Lịch sử vận hành được giữ để đối chiếu.',
            size: 'md',
            fields: [{ type: 'textarea', name: 'reason', label: 'Lý do xóa', placeholder: 'Nhập nội dung…', required: true, maxlength: 500 }],
            submit: { label: 'Xác nhận xóa', variant: 'danger' },
            onSubmit
        });
    };

    // Bấm nút "Tải ..." thì gọi onDownload (hoặc chuyển tới href) và GIỮ hộp thoại mở.
    const keepOpen = (onDownload, href) => async (values, api) => {
        if (typeof onDownload === 'function') await onDownload(values, api);
        else if (href) window.location.href = href;
        return false;
    };

    /* ---------- Tạo tài khoản hàng loạt (file Excel) ---------- */
    Dialogs.accountTemplate = ({
        columns = ['Mã HS/GV *', 'Họ và tên *', 'Vai trò *', 'Lớp', 'Email', 'Số điện thoại', 'Tên đăng nhập'],
        rows = [
            ['HS10231', 'Lê Minh Anh', 'Học sinh', '11A1', 'anh.le@example.edu.vn', '0900000011', ''],
            ['HS10232', 'Đặng Gia Hân', 'Học sinh', '11A1', 'han.dang@example.edu.vn', '0900000012', ''],
            ['GV00018', 'Cô Ngọc', 'Giáo viên', '—', 'ngoc.gv@example.edu.vn', '0900000013', 'gv.ngoc']
        ],
        rules = [
            'Mã HS/GV và Họ tên không được trống.',
            'Vai trò chỉ nhận Học sinh hoặc Giáo viên; Lớp bắt buộc với học sinh.',
            'Email và Số điện thoại có thể để trống; nếu có thì phải hợp lệ (SĐT 8–20 ký tự: số, +, dấu cách, ( ) . -).',
            'Tên đăng nhập có thể để trống để dùng mã HS/GV viết thường.',
            'Không nhập mật khẩu trong bảng; hệ thống cấp mật khẩu tạm riêng khi tạo.'
        ],
        onDownload, downloadHref
    } = {}) => D.open({
        title: 'Mẫu bảng tính tài khoản',
        subtitle: 'Mỗi dòng là một học sinh hoặc giáo viên. Dùng hàng đầu tiên làm tiêu đề cột.',
        size: 'xxxl',
        fields: [
            { type: 'heading', text: 'Các cột: ' + columns.map((c) => c.replace(/\s*\*$/, '')).join(' · ') },
            { type: 'table', columns, rows },
            { type: 'list', items: rules }
        ],
        submit: { label: 'Tải mẫu Excel' },
        onSubmit: keepOpen(onDownload, downloadHref)
    });

    Dialogs.bulkCreateConfirm = ({
        batchCode, fileName, students = 0, teachers = 0, errors = 0, existing = 0, onSubmit
    } = {}) => {
        const total = students + teachers;
        const skipped = errors + existing;
        const parts = (arr) => arr.filter(([n]) => n > 0).map(([n, t]) => `${n} ${t}`).join(', ');
        return D.open({
            title: `Tạo ${total} tài khoản mới?`,
            subtitle: join(batchCode, fileName),
            size: 'lg',
            fields: [
                { type: 'info', rows: [
                    { label: 'Sẽ tạo', value: `${total} tài khoản` + (total ? ' · ' + parts([[students, 'học sinh'], [teachers, 'giáo viên']]) : '') },
                    { label: 'Bỏ qua', value: `${skipped} dòng` + (skipped ? ' · ' + parts([[errors, 'lỗi dữ liệu'], [existing, 'đã tồn tại']]) : '') }
                ] },
                { type: 'note', text: 'Mỗi tài khoản có mật khẩu tạm riêng và phải đổi trong lần đăng nhập đầu. Các tài khoản đã tồn tại được giữ nguyên.' }
            ],
            submit: { label: `Xác nhận tạo ${total} tài khoản`, disabled: total === 0 },
            onSubmit
        });
    };

    // accounts: [{ full_name, code, username, password }]. Chỉ xem trước tối đa `previewLimit` tài khoản.
    Dialogs.accountList = ({ batchCode, accounts = [], previewLimit = 20, onDownload, downloadHref } = {}) => {
        const shown = accounts.slice(0, previewLimit);
        const fields = [{ type: 'note', text: 'Tệp Excel chứa họ tên, mã HS/GV, lớp, tên đăng nhập và mật khẩu tạm. Cấp đúng thông tin cho từng người dùng; yêu cầu đổi mật khẩu khi đăng nhập lần đầu.' }];
        shown.forEach((a, i) => {
            fields.push({ type: 'heading', text: join(a.full_name, a.code) });
            fields.push({ type: 'row', fields: [
                { type: 'text', name: `u${i}`, label: 'Tên đăng nhập', value: a.username, readonly: true },
                { type: 'text', name: `p${i}`, label: 'Mật khẩu tạm', value: a.password, readonly: true }
            ] });
        });
        const more = accounts.length > shown.length ? ` (tổng ${accounts.length} tài khoản trong tệp)` : '';
        return D.open({
            title: 'Danh sách cấp tài khoản',
            subtitle: join(batchCode, 'Chỉ bao gồm các tài khoản đã tạo thành công.'),
            size: 'wide',
            fields,
            hint: `Xem trước ${shown.length} tài khoản${more}. Các dòng bị bỏ qua hoặc tạo thất bại không có trong tệp cấp phát.`,
            hintSmall: true,
            submit: { label: 'Tải danh sách Excel' },
            onSubmit: keepOpen(onDownload, downloadHref)
        });
    };

    /* ---------- Thiết bị ---------- */
    Dialogs.editEquipment = ({ code, name = '', location = '', description = '', specs = '', onSubmit } = {}) => D.open({
        title: 'Chỉnh sửa thiết bị',
        subtitle: join(code, name),
        size: 'xxl',
        fields: [
            { type: 'text', name: 'name', label: 'Tên thiết bị', value: name, required: true, maxlength: 120 },
            { type: 'row', fields: [
                { type: 'text', name: 'code', label: 'Mã thiết bị', value: code, readonly: true },
                { type: 'text', name: 'location', label: 'Vị trí', value: location, maxlength: 120 }
            ] },
            { type: 'textarea', name: 'description', label: 'Mô tả', value: description, maxlength: 1000 },
            { type: 'textarea', name: 'specs', label: 'Thông số', value: specs, maxlength: 1000 }
        ],
        hint: 'Số lượng thay đổi qua nhập kho, bàn giao, nhận trả hoặc kiểm kê. Không sửa trực tiếp số lượng đang mượn tại đây.',
        hintSmall: true,
        submit: { label: 'Lưu thiết bị' },
        onSubmit
    });

    /* ---------- Kiểm duyệt ---------- */
    Dialogs.hidePost = ({ onSubmit } = {}) => D.open({
        title: 'Ẩn bài viết',
        subtitle: 'Nội dung bị ẩn khỏi diễn đàn nhưng vẫn giữ thông tin để quản lý và xem lại.',
        size: 'lg',
        fields: [{ type: 'textarea', name: 'reason', label: 'Lý do ẩn', placeholder: 'Nhập lý do ẩn', required: true, maxlength: 500 }],
        hint: 'Tác giả nhận thông báo kèm lý do. Chỉ kết luận sau khi đã xem đầy đủ ngữ cảnh.',
        hintSmall: true,
        submit: { label: 'Xác nhận ẩn' },
        onSubmit
    });

    Dialogs.keepPost = ({ onSubmit } = {}) => D.open({
        title: 'Giữ bài viết?',
        subtitle: 'Bài viết tiếp tục hiển thị và các báo cáo đang mở được đánh dấu đã xem xét.',
        size: 'md',
        fields: [{ type: 'textarea', name: 'reason', label: 'Lý do giữ bài', placeholder: 'Nhập lý do giữ bài', required: true, maxlength: 500 }],
        hint: 'Người báo cáo nhận thông báo kèm lý do này.',
        hintSmall: true,
        submit: { label: 'Xác nhận giữ bài' },
        onSubmit
    });

    Dialogs.restorePost = ({ onSubmit } = {}) => D.open({
        title: 'Hiện lại bài viết?',
        subtitle: 'Bài viết hiển thị trở lại trên diễn đàn.',
        size: 'md',
        fields: [{ type: 'textarea', name: 'reason', label: 'Ghi chú', placeholder: 'Nhập lý do hiện lại', required: true, maxlength: 500 }],
        hint: 'Tác giả nhận thông báo kèm ghi chú này.',
        hintSmall: true,
        submit: { label: 'Hiện lại bài viết' },
        onSubmit
    });

    Dialogs.deletePost = ({ onSubmit } = {}) => D.open({
        title: 'Xóa bài viết?',
        subtitle: 'Thao tác loại bỏ nội dung khỏi diễn đàn.',
        size: 'md',
        fields: [{ type: 'textarea', name: 'reason', label: 'Lý do xóa', placeholder: 'Nhập lý do xóa', required: true, maxlength: 500 }],
        hint: 'Kiểm tra đúng bài viết và lý do trước khi xác nhận. Có thể dùng Ẩn bài viết khi cần xem xét thêm.',
        hintSmall: true,
        submit: { label: 'Xác nhận xóa', variant: 'danger' },
        onSubmit
    });

    /* ---------- Học sinh / giáo viên: báo sự cố thiết bị, viết bài ---------- */
    const DOC_EXT = /\.(pdf|docx?|xlsx?|pptx?)$/i;
    const DOC_MIME = ['application/pdf', 'application/msword', 'application/vnd.ms-excel', 'application/vnd.ms-powerpoint',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.openxmlformats-officedocument.presentationml.presentation', ''];   // '' = trình duyệt không nhận ra loại tệp → kiểm tra theo đuôi
    const attachmentField = () => ({
        type: 'file', name: 'attachment', label: 'Tệp đính kèm', hint: 'PDF, Word, Excel, PowerPoint',
        accept: DOC_MIME, maxSize: 5 * 1024 * 1024,
        errorMessage: 'Chỉ nhận PDF, Word, Excel hoặc PowerPoint, tối đa 5 MB.',
        validate: (f) => (f && !DOC_EXT.test(f.name) ? 'Chỉ nhận PDF, Word, Excel hoặc PowerPoint, tối đa 5 MB.' : '')
    });

    Dialogs.filePayload = (file) => !file ? Promise.resolve(null) : new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve({ name: file.name, data: String(r.result).split(',')[1] || '' });
        r.onerror = () => reject(new Error('Không đọc được tệp đính kèm.'));
        r.readAsDataURL(file);
    });

    Dialogs.reportIssue = ({ ticketCode = '', items = [], onSubmit } = {}) => D.open({
        title: 'Báo sự cố thiết bị',
        subtitle: 'Báo ngay khi phát hiện thiết bị không hoạt động hoặc có nguy cơ mất an toàn.',
        size: 'xxl',
        fields: [
            { type: 'text', name: 'ticket', label: 'Phiếu mượn', value: ticketCode, readonly: true },
            { type: 'select', name: 'equipment_id', label: 'Thiết bị gặp sự cố', required: true,
              options: items.map((i) => ({ value: i.value, label: i.label })) },
            { type: 'number', name: 'quantity', label: 'Số lượng gặp sự cố', value: 1, min: 1, integer: true, required: true,
              validate: (v, all) => {
                  const it = items.find((i) => String(i.value) === String(all.equipment_id));
                  return it && it.max != null && v > it.max ? `Bạn chỉ đang mượn ${it.max} thiết bị này.` : '';
              } },
            { type: 'textarea', name: 'note', label: 'Mô tả sự cố', required: true, maxlength: 500, rows: 5 },
            { type: 'note', text: 'Ngừng sử dụng thiết bị nếu có dấu hiệu bất thường và liên hệ quản lý phòng STEM.', small: true },
            attachmentField()
        ],
        cancelLabel: 'Đóng',
        submit: { label: 'Gửi báo cáo' },
        onSubmit: async (v, dlg) => onSubmit && onSubmit({ ...v, attachment: await Dialogs.filePayload(v.attachment) }, dlg)
    });

    Dialogs.cancelLoan = ({ ticketCode = '', purpose = '', onSubmit } = {}) => D.open({
        title: 'Hủy yêu cầu mượn?',
        subtitle: [ticketCode, purpose].filter(Boolean).join(' · '),
        text: 'Yêu cầu chưa được bàn giao sẽ chuyển sang đã hủy. Bạn có thể tạo phiếu mới khi cần.',
        size: 'md',
        fields: [{ type: 'textarea', name: 'reason', label: 'Lý do hủy (không bắt buộc)', placeholder: 'Nhập lý do hủy (không bắt buộc)', maxlength: 500, rows: 4 }],
        cancelLabel: 'Đóng',
        submit: { label: 'Hủy yêu cầu', variant: 'danger' },
        onSubmit
    });

    Dialogs.requestSent = ({ ticketCode = '', onView, onClose } = {}) => D.open({
        title: 'Đã gửi yêu cầu mượn',
        subtitle: `${ticketCode} · Chờ quản lý xét duyệt`,
        size: 'md',
        fields: [
            { type: 'badge', text: 'Chờ duyệt', tone: 'warning' },
            { type: 'note', text: 'Bạn sẽ nhận thông báo khi có kết quả. Hãy đợi xác nhận được duyệt trước khi đến nhận thiết bị.' }
        ],
        cancelLabel: 'Đóng',
        submit: { label: 'Xem phiếu vừa gửi' },
        onSubmit: async () => { if (onView) { await onView(); return false; } },   // chuyển trang → giữ hộp thoại, tránh gọi onClose
        onClose
    });

    Dialogs.saved = ({ title = 'Đã lưu thông tin', text = 'Thao tác đã được ghi nhận. Bạn có thể đóng hộp thoại và tiếp tục sử dụng.', onClose } = {}) => D.open({
        title,
        text,
        size: 'sm',
        cancelLabel: 'Đóng',
        onClose
    });

    Dialogs.writePost = ({ topics = ['Lập trình & AI', 'Robot & tự động hóa', 'Thiết kế & in 3D', 'Hoạt động STEM'], onSubmit } = {}) => D.open({
        title: 'Viết bài trên diễn đàn',
        subtitle: 'Chia sẻ câu hỏi, kinh nghiệm hoặc dự án STEM với mọi người.',
        size: 'xxl',
        fields: [
            { type: 'select', name: 'topic', label: 'Chủ đề', required: true, options: topics.map((t) => ({ value: t, label: t })) },
            { type: 'text', name: 'title', label: 'Tiêu đề', placeholder: 'Nhập tiêu đề', required: true, maxlength: 200 },
            { type: 'textarea', name: 'body', label: 'Nội dung', placeholder: 'Nhập nội dung', required: true, maxlength: 10000, rows: 6 },
            { type: 'url', name: 'link_url', label: 'Liên kết đính kèm (không bắt buộc)', placeholder: 'https://…', maxlength: 2000 },
            attachmentField(),
            { type: 'note', text: 'Đăng bài với nội dung rõ ràng, tôn trọng cộng đồng và không chia sẻ thông tin cá nhân.', small: true }
        ],
        cancelLabel: 'Đóng',
        submit: { label: 'Đăng bài' },
        onSubmit: async (v, dlg) => onSubmit && onSubmit({ ...v, attachment: await Dialogs.filePayload(v.attachment) }, dlg)
    });

    /* ---------- Tiện ích ---------- */
    // Mật khẩu tạm dạng STEM-7K2M9 (bỏ ký tự dễ nhầm 0/O, 1/I). Nên tạo ở server rồi trả về;
    // hàm này chỉ để demo / dùng tạm.
    Dialogs.randomPassword = () => {
        const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        const buf = new Uint32Array(5);
        (window.crypto || window.msCrypto).getRandomValues(buf);
        return 'STEM-' + Array.from(buf, (x) => chars[x % chars.length]).join('');
    };

    window.Dialogs = Dialogs;
})();
