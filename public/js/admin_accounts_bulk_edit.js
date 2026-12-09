/* ===== admin_accounts_bulk_edit.js — Tải danh sách tài khoản → sửa trong Excel → nạp lại để cập nhật hàng loạt ===== */
(function () {
    'use strict';
    const { esc, api } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);

    const MAX_SIZE = 5 * 1024 * 1024;
    const HEADERS = ['Mã HS/GV', 'Họ và tên', 'Vai trò', 'Lớp', 'Email', 'Số điện thoại', 'Tên đăng nhập', 'Trạng thái'];
    const MATCH = [
        ['code', ['ma hs/gv', 'ma hs gv', 'ma hs', 'ma gv', 'ma']], ['full_name', ['ho va ten', 'ho ten', 'ten']], ['role', ['vai tro']],
        ['class_name', ['lop']], ['email', ['email', 'thu dien tu', 'mail']], ['phone', ['so dien thoai', 'dien thoai', 'sdt']], ['username', ['ten dang nhap', 'tai khoan']], ['status', ['trang thai']]
    ];
    const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();
    const ROLE_TEXT = { student: 'Học sinh', teacher: 'Giáo viên' };

    let rows = [];
    let busy = false;
    const show = (id) => { ['step-pick', 'step-preview', 'step-done'].forEach((s) => { $(s).hidden = s !== id; }); window.scrollTo(0, 0); };
    const setErr = (id, msg) => { const b = $(id); b.textContent = msg || ''; b.hidden = !msg; };

    /* ---------- 1. Tải danh sách ---------- */
    $('btn-export').addEventListener('click', async () => {
        setErr('export-error', '');
        if (!window.XLSX) return setErr('export-error', 'Không tải được thư viện Excel. Tải lại trang rồi thử lại.');
        const q = new URLSearchParams();
        if ($('x-role').value) q.set('role', $('x-role').value);
        if ($('x-class').value) q.set('class', $('x-class').value);
        const { ok, data } = await api('/api/admin/accounts/export?' + q);
        if (!ok || !data.success) return setErr('export-error', data.message || 'Không tải được danh sách. Vui lòng thử lại.');
        if (!data.data.length) return setErr('export-error', 'Không có tài khoản nào khớp bộ lọc.');
        const aoa = [HEADERS, ...data.data.map((u) => [u.code || '', u.full_name, ROLE_TEXT[u.role] || u.role, u.class_name || '', u.email || '', u.phone || '', u.username, u.status_text])];
        const ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!cols'] = [{ wch: 14 }, { wch: 28 }, { wch: 11 }, { wch: 8 }, { wch: 30 }, { wch: 16 }, { wch: 20 }, { wch: 16 }];
        const guide = [['Hướng dẫn cập nhật hàng loạt'],
            ['Sửa trực tiếp các ô Họ và tên, Lớp, Email, Số điện thoại, Tên đăng nhập, Trạng thái rồi lưu tệp và nạp lại trên hệ thống.'],
            ['KHÔNG sửa cột Mã HS/GV (hệ thống dùng mã này để tìm tài khoản). Không đổi Vai trò. Không thêm dòng mới.'],
            ['Trạng thái: Hoạt động hoặc Ngừng hoạt động.'],
            ['Lớp hợp lệ: ' + data.classes.join(', ')]];
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Tai khoan');
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(guide), 'Huong dan');
        const d = new Date();
        XLSX.writeFile(wb, `tai-khoan-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.xlsx`);
    });

    /* ---------- 2. Đọc tệp đã sửa ---------- */
    async function readFile(file) {
        setErr('pick-error', '');
        if (!file) return;
        if (!/\.(xlsx|csv)$/i.test(file.name)) return setErr('pick-error', 'Chỉ nhận tệp Excel (.xlsx) hoặc CSV (.csv).');
        if (file.size > MAX_SIZE) return setErr('pick-error', 'Tệp vượt quá 5 MB.');
        if (!window.XLSX) return setErr('pick-error', 'Không tải được thư viện đọc bảng tính. Tải lại trang rồi thử lại.');
        try {
            const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', codepage: 65001 });
            const grid = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
            let h = -1, map = {};
            for (let i = 0; i < Math.min(grid.length, 15) && h < 0; i++) {
                const m = {};
                grid[i].forEach((c, ci) => {
                    const f = fold(c);
                    if (!f) return;
                    for (const [field, keys] of MATCH) {
                        if (m[field] === undefined && keys.some((k) => f === k || f.startsWith(k + ' '))) { m[field] = ci; break; }
                    }
                });
                if (m.code !== undefined || (m.username !== undefined && m.full_name !== undefined)) { h = i; map = m; }
            }
            if (h < 0) return setErr('pick-error', 'Không tìm thấy hàng tiêu đề có cột “Mã HS/GV”. Hãy dùng tệp tải từ trang này.');

            rows = [];
            for (let i = h + 1; i < grid.length; i++) {
                const line = grid[i];
                if (line.every((c) => String(c).trim() === '')) continue;
                const r = { row: i + 1 };
                // Cột không có trong tệp thì không gửi (giữ nguyên dữ liệu); cột có nhưng ô trống thì gửi chuỗi rỗng
                Object.keys(map).forEach((f) => { r[f] = String(line[map[f]] ?? '').trim(); });
                rows.push(r);
            }
            if (!rows.length) return setErr('pick-error', 'Tệp không có dòng dữ liệu nào bên dưới hàng tiêu đề.');
            if (rows.length > 3000) return setErr('pick-error', `Tệp có ${rows.length} dòng, vượt giới hạn 3.000 dòng. Hãy tách tệp.`);
            $('dz-title').textContent = file.name;
            await preview();
        } catch (e) {
            setErr('pick-error', 'Không đọc được tệp. Kiểm tra lại định dạng rồi chọn lại.');
        }
    }

    /* ---------- 3. Xem trước thay đổi ---------- */
    const TAG = { update: ['Sẽ cập nhật', 'badge-success'], same: ['Không thay đổi', 'badge-neutral'], error: ['Lỗi · bỏ qua', 'badge-error'] };

    async function preview() {
        const { ok, data } = await api('/api/admin/accounts/bulk-update/preview', 'POST', { rows });
        if (!ok || !data.success) return setErr('pick-error', data.message || 'Không kiểm tra được dữ liệu. Vui lòng thử lại.');
        const s = data.summary;
        $('imp-stats').innerHTML = [['Tổng số dòng', s.total, ''], ['Sẽ cập nhật', s.update, 'ok'], ['Không thay đổi', s.same, ''], ['Dòng lỗi (bỏ qua)', s.error, s.error ? 'warn' : '']]
            .map(([l, v, c]) => `<div class="inv-stat"><span class="inv-stat-label">${esc(l)}</span><span class="inv-stat-value ${c}">${v}</span></div>`).join('');
        $('imp-body').innerHTML = data.data.map((r) => {
            const [t, cls] = TAG[r.action];
            const detail = r.action === 'update'
                ? r.changes.map((c) => `<div>${esc(c.label)}: <s>${esc(c.from || '(trống)')}</s> → <strong>${esc(c.to || '(trống)')}</strong></div>`).join('')
                : r.issues.map((x) => `<div class="imp-issue">${esc(x)}</div>`).join('');
            return `<tr class="${r.action === 'error' ? 'bad' : ''}"><td>${r.row}</td><td><strong>${esc(r.key || '—')}</strong></td><td>${esc(r.full_name || '—')}</td>
                <td><span class="${cls}">${esc(t)}</span></td><td>${detail || '—'}</td></tr>`;
        }).join('');
        $('btn-commit').textContent = s.update ? `Cập nhật ${s.update} tài khoản` : 'Không có thay đổi để cập nhật';
        $('btn-commit').disabled = !s.update;
        setErr('commit-error', '');
        show('step-preview');
    }

    $('btn-commit').addEventListener('click', async () => {
        if (busy) return;
        busy = true; $('btn-commit').disabled = true;
        try {
            const { ok, data } = await api('/api/admin/accounts/bulk-update/commit', 'POST', { rows });
            if (!ok || !data.success) return setErr('commit-error', data.message || 'Không thể cập nhật lúc này. Vui lòng thử lại.');
            $('done-text').innerHTML = `<p>Đã cập nhật <strong>${data.updated}</strong> tài khoản${data.failed ? `, <strong>${data.failed}</strong> dòng lỗi khi ghi (trùng email hoặc tên đăng nhập)` : ''}.</p>`
                + `<p class="small">${data.same} dòng không thay đổi · ${data.skipped} dòng lỗi được bỏ qua.</p>`;
            show('step-done');
        } finally { busy = false; $('btn-commit').disabled = false; }
    });
    $('btn-back').addEventListener('click', () => { rows = []; $('f-file').value = ''; $('dz-title').textContent = 'Chọn tệp Excel/CSV đã sửa hoặc kéo thả vào đây'; show('step-pick'); });

    const dz = $('dz');
    dz.addEventListener('click', () => $('f-file').click());
    dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('f-file').click(); } });
    ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drag'); }));
    dz.addEventListener('drop', (e) => readFile(e.dataTransfer && e.dataTransfer.files[0]));
    $('f-file').addEventListener('click', (e) => e.stopPropagation());
    $('f-file').addEventListener('change', (e) => readFile(e.target.files[0]));

    (async function init() {
        const { ok, data } = await api('/api/admin/accounts/meta');
        if (ok && data.classes) $('x-class').insertAdjacentHTML('beforeend', data.classes.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join(''));
    })();
})();
