// Trang Nhập tài khoản từ bảng tính — BƯỚC 2–4: Kiểm tra dữ liệu · Xác nhận · Kết quả.
// Gắn vào hook window.AccountsImport.onContinue(file) của admin_accounts_import.js (bước 1).
// Đọc tệp ngay trên trình duyệt bằng SheetJS (window.XLSX); logic kiểm tra nằm ở accounts_import_core.js.
//
// API (xem docs/accounts-api.md, mục "Nhập từ bảng tính"):
//   POST /api/admin/accounts/import/check               → dòng nào đã tồn tại
//   POST /api/admin/accounts/import/batches             → mở đợt nhập, trả mã đợt (NH-0014)
//   POST /api/admin/accounts/import/batches/:id/rows    → tạo từng lô dòng, trả kết quả từng dòng
// Thêm ?mock=1 vào địa chỉ trang để chạy thử giao diện khi backend chưa có.
(function () {
    'use strict';

    const { API, esc, api, fmtSize } = window.AccountsUI;
    const Core = window.AccountsImportCore;
    const IMPORT_API = `${API}/import`;
    const MOCK = /[?&]mock(=1|=true)?(&|$)/.test(window.location.search);

    const CHUNK = 20;            // số dòng gửi mỗi lần → thanh tiến độ cập nhật đều
    const MAX_ROWS = 2000;
    const PROBLEM_PAGE = 50;     // số dòng lỗi hiện mỗi lần

    const $ = (id) => document.getElementById(id);
    const pad2 = (n) => String(n).padStart(2, '0');
    
    const viewPick = $('view-pick');
    const view = $('view-flow');
    const barPick = $('bar-pick');
    const bar = $('bar-flow');
    const subEl = $('page-sub');
    const stepEls = Array.from(document.querySelectorAll('#steps .tab'));

    const ICON_INFO = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>';
    const ICON_CLOCK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
    const ICON_CHECK = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12.5 3 3 5-6"/></svg>';

    const SUBS = {
        pick: 'Thêm đồng loạt học sinh và giáo viên bằng một tệp danh sách.',
        map: 'Chọn sheet và kiểm tra hệ thống đã nhận đúng các cột trong tệp.',
        review: 'Xem lỗi theo đúng số dòng trong tệp trước khi chọn tạo tài khoản.',
        confirm: 'Xác nhận đối tượng, thông tin đăng nhập và cách cấp tài khoản trước khi tạo.',
        run: 'Đang tạo tài khoản từ các dòng đã được xác nhận.',
        done: '',
        skipped: ''
    };
    const STEP_OF = { pick: 0, map: 1, review: 1, confirm: 2, run: 3, done: 3, skipped: 3 };

    /* ---------- Trạng thái ---------- */
    let S = null;            // phiên nhập hiện tại (null = chưa đọc tệp)
    let current = 'pick';
    let leaveGuard = false;  // đang tạo, hoặc có mật khẩu tạm chưa tải về

    window.addEventListener('beforeunload', (e) => {
        if (!leaveGuard) return;
        e.preventDefault();
        e.returnValue = '';
    });

    /* ---------- Gọi API (có chế độ chạy thử) ---------- */
    const call = (url, opts) => (MOCK ? mockApi(url, opts) : api(url, opts));

    function showError(title, message) {
        Dialog.open({ title, size: 'md', text: message });
    }

    /* ---------- Khung trang: tiêu đề phụ, các bước, thanh thao tác ---------- */
    function setView(name, sub) {
        current = name;
        const active = STEP_OF[name];
        stepEls.forEach((el, i) => {
            el.classList.toggle('is-done', i < active || (i === 3 && (name === 'done' || name === 'skipped')));
            if (i === active) el.setAttribute('aria-current', 'step'); else el.removeAttribute('aria-current');
        });
        subEl.textContent = sub || SUBS[name];
        const pick = name === 'pick';
        viewPick.hidden = !pick;
        barPick.hidden = !pick;
        view.hidden = pick;
        bar.hidden = pick;
        document.body.classList.toggle('has-action-bar', true);
        window.scrollTo(0, 0);
    }

    // back: { label, href? , onClick? } · actions: [{ label, kind, disabled, onClick }]
    function setBar({ back, hint, actions = [] }) {
        bar.innerHTML = '';
        if (back) {
            const el = document.createElement(back.href ? 'a' : 'button');
            el.className = 'btn-secondary lg';
            if (back.href) el.href = back.href; else el.type = 'button';
            el.textContent = back.label;
            if (back.onClick) el.addEventListener('click', back.onClick);
            if (back.disabled) el.disabled = true;
            bar.appendChild(el);
        }
        const sp = document.createElement('div');
        sp.className = 'spacer';
        bar.appendChild(sp);
        if (hint) {
            const h = document.createElement('span');
            h.className = 'bar-hint';
            h.id = 'bar-hint';
            h.textContent = hint;
            bar.appendChild(h);
        }
        actions.forEach((a) => {
            const el = document.createElement(a.href ? 'a' : 'button');
            if (a.href) el.href = a.href; else el.type = 'button';
            el.className = a.kind === 'secondary' ? 'btn-secondary lg' : 'btn-primary';
            el.id = a.id || '';
            el.textContent = a.label;
            if (!a.href) el.disabled = !!a.disabled;
            if (a.onClick) el.addEventListener('click', a.onClick);
            bar.appendChild(el);
        });
    }

    const notice = (kind, title, msg) => `
        <div class="notice ${kind}" role="${kind === 'error' ? 'alert' : 'note'}">
            ${ICON_INFO}
            <div><div class="notice-title">${esc(title)}</div>${msg ? `<div class="notice-msg">${esc(msg)}</div>` : ''}</div>
        </div>`;

    /* ================= ĐỌC TỆP ================= */
    function readBuffer(file) {
        return new Promise((resolve, reject) => {
            const r = new FileReader();
            r.onload = () => resolve(r.result);
            r.onerror = () => reject(new Error('Không đọc được tệp. Vui lòng chọn lại.'));
            r.readAsArrayBuffer(file);
        });
    }

    function sheetRows(ws) {
        if (!ws || !ws['!ref']) return [];
        const range = window.XLSX.utils.decode_range(ws['!ref']);
        range.s.r = 0; range.s.c = 0;          // luôn tính từ A1 để số dòng trùng với Excel
        return window.XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: true, range })
            .map((r) => r.map((c) => Core.clean(c)));
    }

    // Hàng tiêu đề: dòng đầu (trong 10 dòng đầu) khớp ≥ 2 cột bắt buộc, mặc định dòng 1
    function guessHeader(rows) {
        let best = 0, bestScore = -1;
        for (let i = 0; i < Math.min(rows.length, 10); i++) {
            const m = Core.detectColumns(rows[i]);
            const score = Core.FIELDS.filter((f) => f.required && m[f.key] !== -1).length;
            if (score > bestScore) { best = i; bestScore = score; }
            if (score === 3) break;
        }
        return best + 1;
    }

    function useSheet(name) {
        S.sheet = name;
        S.rows = sheetRows(S.wb.Sheets[name]);
        S.header = guessHeader(S.rows);
        applyHeader(true);
    }

    function applyHeader(redetect) {
        S.header = Math.min(Math.max(1, S.header), Math.max(1, S.rows.length));
        if (redetect) S.mapping = Core.detectColumns(S.rows[S.header - 1] || []);
        S.data = Core.dataRows(S.rows, S.header - 1);
        S.check = null;
    }

    async function load(file) {
        if (!window.XLSX) throw new Error('Không tải được thư viện đọc bảng tính. Kiểm tra kết nối mạng rồi tải lại trang.');
        const buf = await readBuffer(file);
        let wb;
        try {
            wb = window.XLSX.read(buf, { type: 'array', codepage: 65001 });
        } catch (e) {
            throw new Error('Không đọc được nội dung tệp. Tệp có thể bị hỏng hoặc đang đặt mật khẩu.');
        }
        if (!wb.SheetNames.length) throw new Error('Tệp không có sheet nào.');
        const isCsv = /\.csv$/i.test(file.name);
        S = { file, wb, kind: isCsv ? 'CSV' : 'Excel', skip: false };
        // Sheet mặc định: sheet đầu tiên nhận đủ 3 cột bắt buộc, nếu không có thì sheet đầu tiên có dữ liệu
        const scored = wb.SheetNames.map((n) => {
            const rows = sheetRows(wb.Sheets[n]);
            const m = Core.detectColumns(rows[guessHeader(rows) - 1] || []);
            return { n, ok: Core.FIELDS.filter((f) => f.required && m[f.key] !== -1).length, has: rows.length > 1 };
        });
        const pick = scored.find((s) => s.ok === 3) || scored.find((s) => s.has) || scored[0];
        useSheet(pick.n);
    }

    /* ================= BƯỚC 2a — CHỌN SHEET & KIỂM TRA CỘT ================= */
    function columnSelect(f) {
        const opts = Core.columnOptions(S.rows, S.header - 1);
        const val = S.mapping[f.key];
        const placeholder = f.required
            ? `<option value="-1"${val === -1 ? ' selected' : ''}>Chọn cột</option>`
            : `<option value="-1"${val === -1 ? ' selected' : ''}>Không dùng</option>`;
        const missing = f.required && val === -1;
        return `
            <label class="field" for="map-${f.key}">
                <span>${esc(f.label)}${f.required ? ' *' : ' (tùy chọn)'}</span>
                <select id="map-${f.key}" data-map="${f.key}"${missing ? ' aria-invalid="true"' : ''}>
                    ${placeholder}
                    ${opts.map((o) => `<option value="${o.index}"${o.index === val ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}
                </select>
                ${missing ? `<span class="form-error">Chưa chọn cột cho ${esc(f.label)}</span>` : ''}
            </label>`;
    }

    function mapProblem() {
        if (!S.data.length) return 'Sheet này chưa có dòng dữ liệu nào sau hàng tiêu đề. Chọn sheet khác hoặc đổi hàng tiêu đề.';
        if (S.data.length > MAX_ROWS) return `Tệp có ${S.data.length} dòng, vượt giới hạn ${MAX_ROWS} dòng mỗi lần nhập. Hãy chia danh sách thành nhiều tệp.`;
        const missing = Core.FIELDS.filter((f) => f.required && S.mapping[f.key] === -1);
        if (missing.length) return `Chưa chọn cột: ${missing.map((f) => f.label).join(', ')}.`;
        const used = Object.values(S.mapping).filter((i) => i >= 0);
        if (new Set(used).size !== used.length) return 'Mỗi cột trong tệp chỉ được dùng cho một thông tin. Kiểm tra lại các ô chọn cột.';
        return '';
    }

    function renderMap() {
        setView('map');
        const sheetCount = S.wb.SheetNames.length;
        const meta = `${S.kind} · ${S.data.length} dòng dữ liệu · ${sheetCount} sheet`;
        const hasUser = S.mapping.username >= 0;
        const problem = mapProblem();
        const keepFocus = document.activeElement && document.activeElement.id;

        view.innerHTML = `
            <section class="card acc-card" aria-label="Tệp đã chọn">
                <div class="card-head">
                    <div class="file-meta">
                        <h2 class="card-title file-name">${esc(S.file.name)}</h2>
                        <p class="card-text sm">${esc(meta)}</p>
                    </div>
                    <button type="button" class="btn-secondary" id="btn-change-file">Đổi tệp</button>
                </div>
                <div class="field-row">
                    <label class="field" for="sel-sheet">
                        <span>Sheet cần nhập *</span>
                        <select id="sel-sheet">
                            ${S.wb.SheetNames.map((n) => `<option value="${esc(n)}"${n === S.sheet ? ' selected' : ''}>${esc(n)}</option>`).join('')}
                        </select>
                    </label>
                    <label class="field" for="inp-header">
                        <span>Hàng tiêu đề *</span>
                        <input id="inp-header" type="number" min="1" max="${Math.max(1, S.rows.length)}" step="1" value="${S.header}" inputmode="numeric">
                    </label>
                </div>
            </section>

            <section class="card acc-card" aria-labelledby="map-title">
                <div class="card-lines">
                    <h2 class="card-title" id="map-title">Kiểm tra cột dữ liệu</h2>
                    <p class="card-text">Các cột đã được nhận theo hàng tiêu đề. Chỉnh lại lựa chọn nếu bảng của bạn dùng tên cột khác.</p>
                </div>
                <div class="map-grid">
                    ${['code', 'name', 'role', 'class', 'email', 'phone', 'username'].map((k) => columnSelect(Core.FIELDS.find((f) => f.key === k))).join('')}
                </div>
                ${hasUser
                    ? notice('info', 'Tên đăng nhập khi cột này để trống', 'Hệ thống dùng mã HS/GV viết thường, ví dụ HS10244 → hs10244.')
                    : notice('info', 'Chưa chọn cột Tên đăng nhập', 'Hệ thống dùng mã HS/GV viết thường làm tên đăng nhập cho mọi dòng.')}
                ${problem ? notice('error', 'Chưa thể kiểm tra', problem) : ''}
            </section>`;

        $('btn-change-file').addEventListener('click', goPick);
        $('sel-sheet').addEventListener('change', (e) => { useSheet(e.target.value); renderMap(); });
        $('inp-header').addEventListener('change', (e) => {
            S.header = parseInt(e.target.value, 10) || 1;
            applyHeader(true);
            renderMap();
        });
        view.querySelectorAll('[data-map]').forEach((el) => el.addEventListener('change', () => {
            S.mapping[el.dataset.map] = parseInt(el.value, 10);
            S.check = null;
            renderMap();
        }));
        if (keepFocus && $(keepFocus)) $(keepFocus).focus();

        setBar({
            back: { label: 'Quay lại', onClick: goPick },
            actions: [{ label: `Kiểm tra ${S.data.length} dòng`, id: 'btn-check', disabled: !!problem, onClick: runCheck }]
        });
    }

    async function runCheck() {
        const btn = $('btn-check');
        btn.disabled = true;
        btn.textContent = 'Đang kiểm tra…';
        try {
            const local = Core.validate(S.data, S.mapping, null);
            // Chỉ hỏi máy chủ về những dòng đã hợp lệ cục bộ
            const ok = local.rows.filter((r) => r.status === 'ok');
            let existing = { codes: [], usernames: [], emails: [] };
            if (ok.length) {
                const res = await call(`${IMPORT_API}/check`, {
                    method: 'POST',
                    body: {
                        codes: ok.map((r) => r.code),
                        usernames: ok.map((r) => r.username),
                        emails: ok.filter((r) => r.email).map((r) => r.email)
                    }
                });
                existing = (res.data && res.data.existing) || existing;
            }
            S.check = Core.validate(S.data, S.mapping, existing);
            S.skip = false;
            S.problemShown = PROBLEM_PAGE;
            renderReview();
        } catch (e) {
            showError('Chưa kiểm tra được tệp', e.message);
            renderMap();
        }
    }

    /* ---------- Bảng dòng dùng chung (kiểm tra · kết quả · bỏ qua) ----------
     * entry: { row, full_name, code, role_text, class_name, username, status: error|exists|failed|created, issues:[{kind,title,hint}] } */
    const TAG = { error: 'Lỗi dữ liệu', exists: 'Đã tồn tại', failed: 'Tạo thất bại', created: 'Đã tạo' };
    const roleText = (r) => (r.role ? (r.role === 'teacher' ? 'Giáo viên' : 'Học sinh') : (r.role_raw || ''));
    const coreEntry = (r) => ({ row: r.row, full_name: r.full_name, code: r.code, role_text: roleText(r), class_name: r.class_name, username: r.username, status: r.status, issues: r.issues });

    function rowHtml(e) {
        const cls = e.status === 'error' || e.status === 'failed' ? ' is-error' : (e.status === 'exists' ? ' is-exists' : '');
        return `
            <div class="imp-row${cls}" role="row">
                <div>${e.row}</div>
                <div class="acc-name">${e.full_name ? esc(e.full_name) : 'Chưa có họ tên'}</div>
                <div class="acc-wrap">${esc(e.code) || '—'}</div>
                <div>${esc(e.role_text) || '—'}</div>
                <div>${esc(e.class_name) || '—'}</div>
                <div class="acc-wrap">${esc(e.username) || '—'}</div>
                <div>${e.issues.map((i) => `
                    <div class="issue">
                        <span class="row-tag ${i.kind}">${TAG[i.kind]}</span>
                        <div class="acc-sub">${esc(i.title)} · ${esc(i.hint)}</div>
                    </div>`).join('')}</div>
            </div>`;
    }

    const tableHtml = (entries, label) => `
        <div class="acc-table imp-table" role="table" aria-label="${esc(label)}">
            <div class="imp-head" role="row">
                <div>Dòng</div><div>Họ và tên</div><div>Mã HS/GV</div><div>Vai trò</div><div>Lớp</div><div>Tên đăng nhập</div><div>Kết quả kiểm tra</div>
            </div>
            ${entries.map(rowHtml).join('')}
        </div>`;

    /* ================= BƯỚC 2b — KẾT QUẢ KIỂM TRA ================= */
    const issuesOf = (rows) => rows.filter((r) => r.status !== 'ok');

    function renderReview() {
        setView('review');
        const { summary: m, rows } = S.check;
        const problems = issuesOf(rows);
        const n = problems.length;
        const shown = problems.slice(0, S.problemShown);

        const stat = (label, value, sub, tone) => `
            <div class="card acc-card tight stat-card">
                <div class="stat-label">${esc(label)}</div>
                <div class="stat-value ${tone}">${esc(value)}</div>
                <div class="stat-sub">${esc(sub)}</div>
            </div>`;

        let banner = '';
        if (!n) banner = notice('success', `Cả ${m.read} dòng đều hợp lệ`, 'Bạn có thể tiếp tục sang bước xác nhận.');
        else if (!m.ready) banner = notice('error', 'Không có dòng nào có thể tạo tài khoản', 'Sửa tệp nguồn rồi nhập lại để tiếp tục.');
        else banner = notice('warn', `Có ${n} dòng chưa thể tạo tài khoản`,
            `Bạn có thể sửa tệp và nhập lại, hoặc chọn chỉ tạo ${m.ready} dòng hợp lệ bên dưới. Tên trùng nhau vẫn được chấp nhận nếu mã và tên đăng nhập khác nhau.`);

        view.innerHTML = `
            <div class="stat-grid">
                ${stat('Dòng đã đọc', String(m.read), `Trong sheet ${S.sheet}`, 'tone-info')}
                ${stat('Sẵn sàng tạo', String(m.ready), `${m.students} học sinh · ${m.teachers} giáo viên`, 'tone-success')}
                ${stat('Lỗi dữ liệu', pad2(m.errors), 'Cần sửa trong tệp nguồn', 'tone-error')}
                ${stat('Đã tồn tại', pad2(m.exists), 'Sẽ bỏ qua · Không ghi đè', 'tone-warn')}
            </div>
            ${banner}
            ${n ? `
            <div class="list-head">
                <h2 class="card-title">${n} dòng có vấn đề</h2>
                <button type="button" class="btn-secondary" id="btn-refix">Sửa tệp &amp; nhập lại</button>
            </div>
            ${tableHtml(shown.map(coreEntry), 'Các dòng có vấn đề')}
            ${n > shown.length ? `<div class="more-row"><button type="button" class="btn-secondary" id="btn-more">Hiện thêm ${Math.min(PROBLEM_PAGE, n - shown.length)} dòng (còn ${n - shown.length})</button></div>` : ''}
            ${m.ready ? `
            <label class="card acc-card tight choice-card">
                <span class="choice"><input type="checkbox" id="chk-skip"${S.skip ? ' checked' : ''}>
                <span><strong>Bỏ qua ${n} dòng trên và chỉ tạo ${m.ready} tài khoản hợp lệ</strong>
                <span class="acc-sub">Các dòng bị bỏ qua không bị thay đổi gì. Bạn có thể sửa tệp và nhập lại sau.</span></span></span>
            </label>` : ''}` : ''}`;

        const refix = $('btn-refix');
        if (refix) refix.addEventListener('click', startOver);
        const more = $('btn-more');
        if (more) more.addEventListener('click', () => { S.problemShown += PROBLEM_PAGE; renderReview(); $('btn-more') && $('btn-more').focus(); });
        const chk = $('chk-skip');
        if (chk) chk.addEventListener('change', () => { S.skip = chk.checked; updateReviewBar(); });

        updateReviewBar();
    }

    function updateReviewBar() {
        const { summary: m } = S.check;
        const n = m.errors + m.exists;
        const canGo = m.ready > 0 && (n === 0 || S.skip);
        let hint = '';
        if (n === 0) hint = 'Tất cả dòng đều hợp lệ';
        else if (!m.ready) hint = 'Không có dòng hợp lệ để tạo';
        else hint = S.skip ? `Đã chọn bỏ qua ${n} dòng` : 'Chọn cách xử lý các dòng có vấn đề';
        setBar({
            back: { label: 'Quay lại', onClick: renderMap },
            hint,
            actions: [{ label: `Tiếp tục với ${m.ready} tài khoản`, disabled: !canGo, onClick: renderConfirm }]
        });
    }

    /* ================= BƯỚC 3 — XÁC NHẬN ================= */
    const readyRows = () => S.check.rows.filter((r) => r.status === 'ok');

    function renderConfirm() {
        setView('confirm');
        const { summary: m } = S.check;
        const n = m.errors + m.exists;
        const userLine = S.mapping.username >= 0
            ? `Lấy từ cột ${Core.colLetter(S.mapping.username)}; nếu trống dùng mã HS/GV viết thường`
            : 'Dùng mã HS/GV viết thường';

        view.innerHTML = `
            <div class="acc-grid">
                <section class="card acc-card" aria-labelledby="cf-title">
                    <h2 class="card-title" id="cf-title">${m.ready} tài khoản sẽ được tạo</h2>
                    <dl class="kv">
                        <dt>Nguồn dữ liệu</dt><dd>${esc(S.file.name)}</dd>
                        <dt>Sheet</dt><dd>${esc(S.sheet)} · Hàng tiêu đề ${S.header}</dd>
                        <dt>Đối tượng</dt><dd>${m.students} học sinh · ${m.teachers} giáo viên</dd>
                        <dt>Tên đăng nhập</dt><dd>${esc(userLine)}</dd>
                    </dl>

                    <h3 class="card-title">Cấp mật khẩu</h3>
                    <label class="field" for="cf-pw">
                        <span>Mật khẩu ban đầu</span>
                        <input id="cf-pw" type="text" value="Tạo ngẫu nhiên riêng cho từng tài khoản" readonly disabled>
                    </label>
                    <label class="choice"><input type="checkbox" checked disabled><span class="card-text">Bắt buộc đổi mật khẩu trong lần đăng nhập đầu tiên.</span></label>
                    <p class="card-text">Sau khi tạo, bạn có thể tải danh sách tài khoản và mật khẩu tạm để cấp cho đúng từng học sinh hoặc giáo viên. Chưa tự động gửi email.</p>
                </section>

                <aside class="card acc-card tight" aria-label="Dòng bỏ qua">
                    ${n ? `
                    <span class="badge badge-warn skip-badge">Bỏ qua ${n} dòng</span>
                    <div class="card-lines">
                        ${m.errors ? `<strong>${m.errors} dòng lỗi dữ liệu</strong>` : ''}
                        ${m.exists ? `<strong>${m.exists} tài khoản đã tồn tại</strong>` : ''}
                    </div>
                    <p class="card-text">Đợt này chỉ tạo tài khoản mới. Thông tin tài khoản đã có được giữ nguyên. Bạn có thể sửa các dòng lỗi và nhập lại sau.</p>
                    <button type="button" class="btn-secondary" id="btn-review-back">Xem lại các dòng có vấn đề</button>`
                    : `
                    <span class="badge badge-success skip-badge">Không bỏ qua dòng nào</span>
                    <p class="card-text">Tất cả ${m.read} dòng trong tệp đều hợp lệ và chưa có tài khoản.</p>`}
                </aside>
            </div>
            ${notice('info', 'Kiểm tra trước khi tạo', `Đảm bảo danh sách đúng đối tượng và số lượng. Khi xác nhận, hệ thống bắt đầu tạo ${m.ready} tài khoản mới.`)}`;

        const rb = $('btn-review-back');
        if (rb) rb.addEventListener('click', renderReview);

        setBar({
            back: { label: 'Quay lại', onClick: renderReview },
            hint: n ? `Bỏ qua ${n} dòng đã chọn` : '',
            actions: [{ label: `Tạo ${m.ready} tài khoản`, onClick: startCreate }]
        });
    }

    /* ================= BƯỚC 4 — TẠO & KẾT QUẢ ================= */
    const sentByRow = () => new Map(S.sent.map((r) => [r.row, r]));
    const resultsOf = (status) => Array.from(S.results.values()).filter((x) => x.status === status);

    async function startCreate() {
        const rows = readyRows();
        S.total = rows.length;
        S.results = new Map();            // row → { row, status: created|skipped|failed, username, password, message }
        S.passwordsSaved = false;
        S.batch = null;
        S.tab = null;
        S.shown = {};
        S.sent = rows.map((r) => ({ row: r.row, code: r.code, full_name: r.full_name, role: r.role, class_name: r.role === 'student' ? r.class_name : '', email: r.email, phone: r.phone, username: r.username }));
        S.run = { total: rows.length, done: 0, retry: false };
        renderRun();
        await process(S.sent);
    }

    // Chỉ gửi lại các dòng "failed"; các dòng đã tạo được giữ nguyên
    async function retryFailed() {
        const list = S.sent.filter((r) => (S.results.get(r.row) || {}).status === 'failed');
        if (!list.length) return;
        list.forEach((r) => S.results.delete(r.row));
        S.run = { total: list.length, done: 0, retry: true };
        renderRun();
        await process(list);
    }

    function renderRun() {
        const { total, retry } = S.run;
        setView('run', retry ? `Chỉ thử lại ${total} dòng chưa tạo được trong đợt này.` : undefined);
        leaveGuard = true;
        const text = retry
            ? `${resultsOf('created').length} tài khoản đã tạo thành công được giữ nguyên. ${skippedEntries().length} dòng lỗi hoặc trùng từ tệp vẫn được bỏ qua.`
            : 'Mỗi người dùng được cấp tên đăng nhập và mật khẩu tạm riêng. Kết quả sẽ tách rõ những dòng đã tạo, bị bỏ qua và cần thử lại.';
        view.innerHTML = `
            <section class="card acc-card run-card" aria-labelledby="run-title" aria-busy="true">
                <h2 class="run-title" id="run-title">${retry ? `Đang thử lại ${total} tài khoản…` : `Đang tạo ${total} tài khoản…`}</h2>
                <span class="status-pill running">${ICON_CLOCK}<span>${retry ? 'Đang thử lại…' : 'Đang tạo tài khoản…'}</span></span>
                <div>
                    <div class="run-count" id="run-count" aria-live="polite"></div>
                    <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="0" id="run-bar"><span></span></div>
                </div>
                <p class="card-text">${esc(text)}</p>
                <dl class="kv">
                    <dt>Mã đợt nhập</dt><dd id="run-batch">${S.batch ? esc(S.batch.code) : '…'}</dd>
                    <dt>Tệp nguồn</dt><dd>${esc(S.file.name)}</dd>
                </dl>
            </section>`;
        paintProgress();
        setBar({
            hint: 'Đang xử lý, kết quả sẽ hiển thị tại đây.',
            actions: [{ label: retry ? `Đang thử lại ${total} dòng` : `Đang tạo ${total} tài khoản`, disabled: true }]
        });
    }

    function paintProgress() {
        const c = $('run-count'), b = $('run-bar');
        if (!c || !b) return;
        const { total, done, retry } = S.run;
        c.textContent = retry ? `Đã xử lý ${done} / ${total} dòng cần thử lại` : `Đã xử lý ${done} / ${total} tài khoản`;
        b.setAttribute('aria-valuenow', String(done));
        b.firstElementChild.style.width = `${total ? Math.round((done / total) * 100) : 0}%`;
        const bt = $('run-batch');
        if (bt && S.batch) bt.textContent = S.batch.code;
    }

    async function process(list) {
        try {
            if (!S.batch) {
                const res = await call(`${IMPORT_API}/batches`, {
                    method: 'POST',
                    body: { file_name: S.file.name, sheet: S.sheet, total: S.total, password_mode: 'generate', must_change_password: true }
                });
                S.batch = { id: res.data.id, code: res.data.code };
                paintProgress();
            }
        } catch (e) {
            leaveGuard = false;
            showError('Chưa bắt đầu tạo được tài khoản', e.message);
            renderConfirm();
            return;
        }

        let aborted = false;
        for (let i = 0; i < list.length; i += CHUNK) {
            const chunk = list.slice(i, i + CHUNK);
            if (aborted) {
                chunk.forEach((r) => S.results.set(r.row, { row: r.row, status: 'failed', message: 'Kết nối tạm thời bị gián đoạn' }));
            } else {
                try {
                    const res = await call(`${IMPORT_API}/batches/${S.batch.id}/rows`, { method: 'POST', body: { rows: chunk } });
                    const byRow = new Map(((res.data && res.data.results) || []).map((x) => [x.row, x]));
                    chunk.forEach((r) => {
                        const x = byRow.get(r.row);
                        S.results.set(r.row, x
                            ? { row: r.row, status: x.status, username: x.username || r.username, password: x.password, message: x.message }
                            : { row: r.row, status: 'failed', message: 'Máy chủ không trả kết quả cho dòng này' });
                    });
                } catch (e) {
                    chunk.forEach((r) => S.results.set(r.row, { row: r.row, status: 'failed', message: e.status ? e.message : 'Kết nối tạm thời bị gián đoạn' }));
                    if (!e.status) aborted = true;          // mất kết nối → dừng, các lô còn lại để thử lại sau
                }
            }
            S.run.done += chunk.length;
            paintProgress();
        }
        S.tab = null;
        renderDone();
    }

    /* ---------- Danh sách các nhóm kết quả ---------- */
    function createdEntries() {
        return S.sent.filter((r) => (S.results.get(r.row) || {}).status === 'created').map((r) => ({
            row: r.row, full_name: r.full_name, code: r.code, role_text: roleText(r), class_name: r.class_name,
            username: S.results.get(r.row).username || r.username, status: 'created',
            issues: [{ kind: 'created', title: 'Đã tạo', hint: 'Đổi mật khẩu trong lần đăng nhập đầu tiên' }]
        }));
    }

    function failedEntries() {
        return S.sent.filter((r) => (S.results.get(r.row) || {}).status === 'failed').map((r) => ({
            row: r.row, full_name: r.full_name, code: r.code, role_text: roleText(r), class_name: r.class_name, username: r.username, status: 'failed',
            issues: [{ kind: 'failed', title: S.results.get(r.row).message || 'Lỗi khi xử lý', hint: 'Chưa tạo tài khoản' }]
        }));
    }

    // Dòng bị bỏ qua = dòng lỗi/đã tồn tại từ bước kiểm tra + dòng máy chủ báo đã tồn tại lúc tạo
    function skippedEntries() {
        const out = S.check.rows.filter((r) => r.status !== 'ok').map(coreEntry);
        S.sent.forEach((r) => {
            if ((S.results.get(r.row) || {}).status !== 'skipped') return;
            out.push({
                row: r.row, full_name: r.full_name, code: r.code, role_text: roleText(r), class_name: r.class_name, username: r.username, status: 'exists',
                issues: [{ kind: 'exists', title: r.role === 'teacher' ? 'Mã giáo viên đã có tài khoản' : 'Mã học sinh đã có tài khoản', hint: 'Không ghi đè' }]
            });
        });
        return out.sort((a, b) => a.row - b.row);
    }

    /* ---------- Tải xuống ---------- */
    function download(name, text) {
        const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    function downloadAccounts() {
        const by = sentByRow();
        const lines = resultsOf('created').sort((a, b) => a.row - b.row).map((x) => {
            const r = by.get(x.row);
            // Mật khẩu để nguyên (không thêm dấu ') — máy chủ chỉ sinh chữ và số
            return [Core.csvSafe(r.code), Core.csvSafe(r.full_name), r.role === 'teacher' ? 'Giáo viên' : 'Học sinh', Core.csvSafe(r.class_name), Core.csvSafe(x.username || r.username), x.password || ''];
        });
        download(`tai-khoan-${S.batch.code}.csv`, Core.toCsv(['Mã HS/GV', 'Họ và tên', 'Vai trò', 'Lớp', 'Tên đăng nhập', 'Mật khẩu tạm'], lines));
        S.passwordsSaved = true;
        leaveGuard = false;
        const note = $('pw-note'); if (note) note.remove();
    }

    function downloadSkipped() {
        const lines = skippedEntries().map((e) => [e.row, Core.csvSafe(e.full_name), Core.csvSafe(e.code), TAG[e.status], e.issues.map((i) => `${i.title} · ${i.hint}`).join('; ')]);
        download(`dong-bo-qua-${S.batch.code}.csv`, Core.toCsv(['Dòng', 'Họ và tên', 'Mã HS/GV', 'Trạng thái', 'Lý do'], lines));
    }

    /* ---------- Kết quả cuối ---------- */
    const guardedLink = (href) => (e) => {
        if (!leaveGuard) return;
        e.preventDefault();
        confirmLeaveDialog(() => { leaveGuard = false; window.location.href = href; });
    };

    function renderDone() {
        const sk = skippedEntries();
        const created = createdEntries();
        const failed = failedEntries();
        const nErr = sk.filter((e) => e.status === 'error').length;
        const nEx = sk.length - nErr;
        const hasFailed = failed.length > 0;
        const hasPw = created.some((e) => S.results.get(e.row).password);
        leaveGuard = hasPw && !S.passwordsSaved;

        setView('done', `${S.batch.code} · ${S.file.name}`);
        if (!S.tab || (S.tab === 'failed' && !hasFailed)) S.tab = hasFailed ? 'failed' : 'created';
        const lists = { failed, created };
        const shownN = S.shown[S.tab] || PROBLEM_PAGE;
        const entries = lists[S.tab] || [];
        const shown = entries.slice(0, shownN);

        const stat = (label, value, sub, tone) => `
            <div class="card acc-card tight stat-card">
                <div class="stat-label">${esc(label)}</div>
                <div class="stat-value ${tone}">${esc(value)}</div>
                <div class="stat-sub">${esc(sub)}</div>
            </div>`;

        const skippedParts = [nErr ? `${nErr} lỗi dữ liệu` : '', nEx ? `${nEx} tài khoản đã tồn tại` : ''].filter(Boolean);
        let banner;
        if (hasFailed && !created.length) {
            banner = notice('error', `Chưa tạo được tài khoản nào; ${failed.length} dòng cần thử lại`, 'Kiểm tra kết nối rồi thử lại. Chỉ các dòng thất bại sẽ được gửi lại.');
        } else if (hasFailed) {
            banner = notice('warn', `Đã tạo ${created.length} tài khoản; còn ${failed.length} dòng cần thử lại`,
                `Chỉ ${failed.length} dòng tạo thất bại sẽ được thử lại. ${created.length} tài khoản đã thành công không được tạo lại.`);
        } else {
            banner = notice('success', `Đã tạo đủ ${created.length} tài khoản đã chọn`,
                'Đợt tạo đã hoàn tất.' + (sk.length ? ` ${sk.length} dòng khác trong tệp vẫn chưa được tạo: ${skippedParts.join(' và ')}.` : ''));
        }

        const tab = (id, label, n) => `<button type="button" class="tab" data-tab="${id}"${S.tab === id ? ' aria-current="true"' : ''}>${label} (${n})</button>`;

        view.innerHTML = `
            <div class="stat-grid three">
                ${stat('Đã tạo', String(created.length), 'Tài khoản mới trong đợt này', 'tone-success')}
                ${stat('Tạo thất bại', pad2(failed.length), hasFailed ? 'Lỗi khi xử lý · Có thể thử lại' : 'Không còn dòng cần thử lại', 'tone-error')}
                ${stat('Bỏ qua từ tệp', pad2(sk.length), `${nErr} lỗi dữ liệu · ${nEx} đã tồn tại`, 'tone-warn')}
            </div>
            ${banner}
            <div class="list-head">
                <div class="tabs" role="group" aria-label="Nhóm kết quả">
                    ${hasFailed ? tab('failed', 'Tạo thất bại', failed.length) : ''}
                    ${tab('created', 'Đã tạo', created.length)}
                    ${sk.length ? tab('skipped', 'Bỏ qua', sk.length) : ''}
                </div>
                <span class="spacer"></span>
                ${created.length ? `<button type="button" class="btn-secondary" id="btn-dl">Tải ${created.length} tài khoản đã tạo</button>` : ''}
            </div>
            ${hasPw && !S.passwordsSaved ? '<p class="card-text sm pw-note-strong" id="pw-note">Mật khẩu tạm chỉ hiển thị trong lần này. Hãy tải danh sách tài khoản trước khi rời trang.</p>' : ''}
            ${tableHtml(shown, S.tab === 'failed' ? 'Các dòng tạo thất bại' : 'Các tài khoản đã tạo')}
            ${entries.length > shown.length ? `<div class="more-row"><button type="button" class="btn-secondary" id="btn-more">Hiện thêm ${Math.min(PROBLEM_PAGE, entries.length - shown.length)} dòng (còn ${entries.length - shown.length})</button></div>` : ''}`;

        view.querySelectorAll('[data-tab]').forEach((el) => el.addEventListener('click', () => {
            if (el.dataset.tab === 'skipped') { renderSkipped(); return; }
            S.tab = el.dataset.tab;
            renderDone();
        }));
        const dl = $('btn-dl'); if (dl) dl.addEventListener('click', downloadAccounts);
        const more = $('btn-more');
        if (more) more.addEventListener('click', () => { S.shown[S.tab] = shownN + PROBLEM_PAGE; renderDone(); });

        if (hasFailed) {
            setBar({
                back: { label: 'Về danh sách tài khoản', href: '/admin/accounts', onClick: guardedLink('/admin/accounts') },
                hint: `Không tạo lại ${created.length} tài khoản đã thành công`,
                actions: [{ label: `Thử lại ${failed.length} dòng thất bại`, onClick: retryFailed }]
            });
        } else {
            setBar({
                back: { label: 'Nhập danh sách khác', onClick: confirmLeave(startOver) },
                hint: `Hoàn tất ${created.length} / ${S.total} tài khoản đã chọn`,
                actions: [{ label: 'Về quản lý tài khoản', href: '/admin/accounts', onClick: guardedLink('/admin/accounts') }]
            });
        }
    }

    /* ---------- Màn "Bỏ qua" ---------- */
    function renderSkipped() {
        const sk = skippedEntries();
        const nErr = sk.filter((e) => e.status === 'error').length;
        const nEx = sk.length - nErr;
        setView('skipped', `${S.batch.code} · ${sk.length} dòng trong tệp gốc đã được bỏ qua.`);
        const shownN = S.shown.skipped || PROBLEM_PAGE;
        const shown = sk.slice(0, shownN);
        const msg = [nErr ? `Sửa ${nErr} dòng lỗi dữ liệu trong tệp nguồn rồi nhập lại.` : '', nEx ? `${nEx} tài khoản đã tồn tại không cần tạo mới.` : ''].filter(Boolean).join(' ');

        view.innerHTML = `
            ${notice('warn', `${sk.length} dòng này không được tạo trong đợt ${S.batch.code}`, msg)}
            <div class="list-head"><span class="spacer"></span><button type="button" class="btn-secondary" id="btn-dl-skip">Tải danh sách dòng bị bỏ qua</button></div>
            ${tableHtml(shown, 'Các dòng bị bỏ qua')}
            ${sk.length > shown.length ? `<div class="more-row"><button type="button" class="btn-secondary" id="btn-more">Hiện thêm ${Math.min(PROBLEM_PAGE, sk.length - shown.length)} dòng (còn ${sk.length - shown.length})</button></div>` : ''}`;

        $('btn-dl-skip').addEventListener('click', downloadSkipped);
        const more = $('btn-more');
        if (more) more.addEventListener('click', () => { S.shown.skipped = shownN + PROBLEM_PAGE; renderSkipped(); });

        setBar({
            back: { label: 'Quay lại kết quả', onClick: () => { S.tab = null; renderDone(); } },
            actions: [{ label: 'Nhập tệp đã sửa', onClick: confirmLeave(startOver) }]
        });
    }

    // Dùng hộp thoại của trình duyệt vì cần chặn đồng bộ trước khi rời trang
    function confirmLeaveDialog(proceed) {
        if (window.confirm('Bạn chưa tải danh sách mật khẩu tạm. Mật khẩu chỉ hiển thị một lần, rời trang bây giờ sẽ phải cấp lại từng tài khoản. Vẫn rời trang?')) proceed();
    }
    const confirmLeave = (fn) => () => { if (leaveGuard) confirmLeaveDialog(() => { leaveGuard = false; fn(); }); else fn(); };

    /* ================= ĐIỀU HƯỚNG ================= */
    function goPick() {
        setView('pick');
    }

    function startOver() {
        S = null;
        leaveGuard = false;
        window.AccountsImport.reset();
        setView('pick');
    }

    window.AccountsImport.onContinue = async (file) => {
        try {
            if (S && S.file === file) { renderMap(); return; }   // quay lại bước 1 rồi tiếp tục với cùng tệp
            const btn = $('btn-next');
            btn.disabled = true;
            btn.textContent = 'Đang đọc tệp…';
            try { await load(file); } finally { btn.textContent = 'Tiếp tục'; btn.disabled = !window.AccountsImport.getFile(); }
            renderMap();
        } catch (e) {
            S = null;
            showError('Chưa đọc được tệp này', e.message);
        }
    };

    /* ================= CHẠY THỬ (?mock=1) =================
     * Giả lập 3 endpoint để xem toàn bộ luồng khi backend chưa có. Không dùng ở môi trường thật. */
    const mockState = { retried: new Set() };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const rnd = () => Math.random().toString(36).slice(2, 6) + Math.random().toString(36).slice(2, 6).toUpperCase();
    async function mockApi(url, { body } = {}) {
        await wait(350);
        if (url.endsWith('/check')) {
            return { success: true, data: { existing: { codes: (body.codes || []).filter((c, i) => i % 61 === 60), usernames: [], emails: [] } } };
        }
        if (url.endsWith('/batches')) return { success: true, data: { id: 14, code: 'NH-0014' } };
        return {
            success: true,
            data: {
                results: body.rows.map((r) => {
                    if (r.row % 47 === 0 && !mockState.retried.has(r.row)) { mockState.retried.add(r.row); return { row: r.row, status: 'failed', message: 'Lỗi tạm thời, vui lòng thử lại' }; }
                    return { row: r.row, status: 'created', username: r.username, password: rnd() };
                })
            }
        };
    }
})();
