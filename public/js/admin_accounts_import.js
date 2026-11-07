// Trang Nhập tài khoản từ bảng tính (/admin/accounts-import) — BƯỚC 1: Chọn tệp.
// Kiểm tra định dạng (.xlsx / .csv) và dung lượng (≤ 5 MB) ngay trên trình duyệt.
// Các bước 2–4 (kiểm tra dữ liệu · xác nhận · kết quả) nằm ở admin_accounts_import_flow.js,
// gắn vào hook window.AccountsImport.onContinue(file) bên dưới.
(function () {
    'use strict';

    const { API, fmtSize } = window.AccountsUI;

    const MAX = 5 * 1024 * 1024;
    const OK_EXT = ['xlsx', 'csv'];

    const $ = (id) => document.getElementById(id);
    const zone = $('file-zone');
    const input = $('file-input');
    const titleEl = $('file-title');
    const subEl = $('file-sub');
    const iconEl = $('file-icon');
    const alertBox = $('file-alert');
    const nextBtn = $('btn-next');

    const DEF_TITLE = titleEl.textContent;
    const DEF_SUB = subEl.textContent;

    const ICON_FILE = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/></svg>';
    const ICON_INFO = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>';

    let selected = null;   // tệp hợp lệ đang được chọn

    const extOf = (name) => (String(name).includes('.') ? String(name).split('.').pop().toLowerCase() : '');

    // Trả về { title, message } nếu tệp không dùng được, ngược lại null
    function check(file) {
        const ext = extOf(file.name);
        if (!OK_EXT.includes(ext)) {
            const kind = ext === 'pdf' ? 'Tệp PDF' : (ext ? `Tệp .${ext}` : 'Tệp này');
            return {
                sub: 'Định dạng tệp chưa được hỗ trợ. Vui lòng chọn .xlsx hoặc .csv.',
                title: 'Chưa đọc được tệp này',
                message: `${kind} không phải bảng dữ liệu. Chọn Excel (.xlsx) hoặc CSV (.csv) có hàng tiêu đề.`
            };
        }
        if (file.size === 0) {
            return { sub: 'Tệp trống.', title: 'Chưa đọc được tệp này', message: 'Tệp không có dữ liệu. Chọn tệp có hàng tiêu đề và ít nhất một dòng người dùng.' };
        }
        if (file.size > MAX) {
            return {
                sub: `Tệp ${fmtSize(file.size)} vượt quá giới hạn 5 MB.`,
                title: 'Tệp quá lớn',
                message: 'Chọn tệp tối đa 5 MB. Có thể chia danh sách thành nhiều tệp nhỏ hơn.'
            };
        }
        return null;
    }

    function render(file, problem) {
        zone.classList.toggle('is-error', !!problem);
        zone.classList.toggle('has-file', !!file);
        if (problem) zone.setAttribute('aria-invalid', 'true'); else zone.removeAttribute('aria-invalid');

        iconEl.innerHTML = problem ? ICON_INFO : ICON_FILE;
        titleEl.textContent = file ? file.name : DEF_TITLE;
        subEl.textContent = problem ? problem.sub : (file ? `${fmtSize(file.size)} · Bấm để đổi tệp` : DEF_SUB);

        alertBox.hidden = !problem;
        if (problem) {
            $('alert-title').textContent = problem.title;
            $('alert-msg').textContent = problem.message;
        }
        nextBtn.disabled = !(file && !problem);
    }

    function pick(file) {
        if (!file) return;
        const problem = check(file);
        selected = problem ? null : file;
        render(file, problem);
    }

    /* ---------- Chọn tệp: bấm, bàn phím, kéo thả ---------- */
    zone.addEventListener('click', () => input.click());
    zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
    input.addEventListener('click', (e) => e.stopPropagation());
    input.addEventListener('change', () => { pick(input.files && input.files[0]); input.value = ''; });
    ['dragenter', 'dragover'].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.remove('drag'); }));
    zone.addEventListener('drop', (e) => {
        const files = e.dataTransfer && e.dataTransfer.files;
        if (files && files.length) pick(files[0]);
    });
    // Thả tệp ra ngoài ô chọn thì trình duyệt không được mở tệp thay trang
    ['dragover', 'drop'].forEach((ev) => window.addEventListener(ev, (e) => { if (!zone.contains(e.target)) e.preventDefault(); }));

    /* ---------- Tệp mẫu ---------- */
    $('btn-template').addEventListener('click', () => {
        Dialogs.accountTemplate({ downloadHref: `${API}/template` });
    });

    /* ---------- Tiếp tục ---------- */
    window.AccountsImport = {
        // Gán hàm này để chuyển sang bước 2 (Kiểm tra dữ liệu). Nhận file đã được kiểm tra định dạng/dung lượng.
        onContinue: null,
        getFile: () => selected,
        // Xoá tệp đang chọn (dùng khi bấm "Sửa tệp & nhập lại" ở bước kiểm tra)
        reset: () => { selected = null; render(null, null); }
    };

    nextBtn.addEventListener('click', () => {
        if (!selected) return;
        const hook = window.AccountsImport.onContinue;
        if (typeof hook === 'function') return hook(selected);
        Dialog.open({
            title: 'Đã chọn tệp',
            subtitle: `${selected.name} · ${fmtSize(selected.size)}`,
            size: 'md',
            text: 'Bước "Kiểm tra dữ liệu" đang được hoàn thiện nên chưa thể tiếp tục lúc này.'
        });
    });

    render(null, null);
})();
