/* ===== admin_inventory_import.js — Nhập kho hàng loạt từ bảng tính (.xlsx / .csv) =====
   Tệp được đọc ngay trên trình duyệt (SheetJS); máy chủ kiểm tra lại từng dòng rồi mới ghi. */
(function () {
    'use strict';
    const { esc, api, fmtDate } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);

    const MAX_SIZE = 5 * 1024 * 1024;
    const HEADERS = ['Mã thiết bị', 'Tên thiết bị', 'Lĩnh vực', 'Số lượng nhập', 'Vị trí lưu trữ', 'Ngày nhập kho', 'Nguồn nhập / chứng từ', 'Mô tả ngắn', 'Thông số kỹ thuật', 'Lưu ý khi sử dụng'];
    const FIELDS = ['code', 'name', 'category', 'quantity', 'location', 'received_date', 'source', 'description', 'specs', 'usage_note'];
    // Từ khóa nhận diện tiêu đề cột (đã bỏ dấu, viết thường). Thứ tự quan trọng: "ma thiet bi" trước "thiet bi"
    const MATCH = [
        ['code', ['ma thiet bi', 'ma tb', 'ma']], ['name', ['ten thiet bi', 'ten']], ['category', ['linh vuc', 'danh muc', 'loai']],
        ['quantity', ['so luong']], ['location', ['vi tri']], ['received_date', ['ngay nhap', 'ngay']],
        ['source', ['nguon', 'chung tu']], ['description', ['mo ta']], ['specs', ['thong so']], ['usage_note', ['luu y']]
    ];
    const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/\s+/g, ' ').trim();

    let rows = [];       // dòng đã đọc từ tệp
    let fileName = '';
    let busy = false;

    const show = (id) => { ['step-pick', 'step-preview', 'step-done'].forEach((s) => { $(s).hidden = s !== id; }); window.scrollTo(0, 0); };
    const setErr = (id, msg) => { const b = $(id); b.textContent = msg || ''; b.hidden = !msg; };

    /* ---------- Biểu mẫu .xlsx dựng ngay trên trình duyệt ---------- */
    let categories = [];
    $('btn-tpl-xlsx').addEventListener('click', () => {
        if (!window.XLSX) return setErr('pick-error', 'Không tải được thư viện bảng tính. Dùng biểu mẫu CSV hoặc tải lại trang.');
        const wb = XLSX.utils.book_new();
        const data = [HEADERS,
            ['ARD-UNO-R3', 'Arduino Uno R3', categories[0] || 'Vi điều khiển', 20, 'Tủ A1 · Ngăn 02', '01/09/2026', 'Phiếu nhập 015/2026', 'Bo mạch vi điều khiển', 'ATmega328P, 5V', 'Không cấp nguồn quá 12V'],
            ['SEN-HCSR04', 'Cảm biến siêu âm HC-SR04', categories[1] || 'Cảm biến', 30, 'Tủ B2 · Ngăn 01', '01/09/2026', 'Phiếu nhập 015/2026', '', '', ''],
            ['LK-LED-5MM-DO', 'LED 5mm đỏ', categories.includes('Linh kiện') ? 'Linh kiện' : categories[0], 200, 'Tủ C1 · Hộp 03', '01/09/2026', 'Phiếu nhập 016/2026', 'Đèn LED đơn sắc', '5mm, 2V, 20mA', 'Cần điện trở hạn dòng']];
        const ws = XLSX.utils.aoa_to_sheet(data);
        ws['!cols'] = HEADERS.map((h) => ({ wch: Math.max(14, h.length + 2) }));
        XLSX.utils.book_append_sheet(wb, ws, 'Nhap kho');
        const guide = [['Hướng dẫn'],
            ['Xóa 3 dòng ví dụ rồi điền dữ liệu của bạn, mỗi dòng là một lần nhập kho.'],
            ['Bắt buộc: Mã thiết bị, Số lượng nhập. Thiết bị mới cần thêm Tên, Lĩnh vực, Vị trí lưu trữ.'],
            ['Mã đã có trong kho: hệ thống cộng thêm số lượng (tên, lĩnh vực, vị trí giữ nguyên).'],
            ['Ngày nhập kho: dd/mm/yyyy, bỏ trống = ngày nhập.'],
            ['Lĩnh vực hợp lệ: ' + categories.join(', ')]];
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(guide), 'Huong dan');
        XLSX.writeFile(wb, 'mau-nhap-kho.xlsx');
    });

    /* ---------- Đọc tệp ---------- */
    const cellText = (v) => {
        if (v instanceof Date) {   // ngày Excel → yyyy-mm-dd (cộng 12 giờ để tránh lệch múi giờ / giây)
            const t = new Date(v.getTime() - v.getTimezoneOffset() * 60000 + 12 * 3600000);
            return t.toISOString().slice(0, 10);
        }
        return String(v ?? '').trim();
    };

    async function readFile(file) {
        setErr('pick-error', '');
        if (!file) return;
        if (!/\.(xlsx|csv)$/i.test(file.name)) return setErr('pick-error', 'Chỉ nhận tệp Excel (.xlsx) hoặc CSV (.csv).');
        if (file.size > MAX_SIZE) return setErr('pick-error', 'Tệp vượt quá 5 MB.');
        if (!window.XLSX) return setErr('pick-error', 'Không tải được thư viện đọc bảng tính. Tải lại trang rồi thử lại.');
        try {
            const wb = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true, codepage: 65001 });
            const ws = wb.Sheets[wb.SheetNames[0]];
            const grid = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: '', blankrows: true });

            // Hàng tiêu đề = hàng đầu tiên nhận ra cột "Mã" và "Số lượng"
            let h = -1, map = {};
            for (let i = 0; i < Math.min(grid.length, 15) && h < 0; i++) {
                const m = {};
                grid[i].forEach((c, ci) => {
                    const f = fold(c);
                    if (!f) return;
                    for (const [field, keys] of MATCH) {
                        if (m[field] === undefined && keys.some((k) => f === k || f.startsWith(k + ' ') || (k.length > 3 && f.includes(k)))) { m[field] = ci; break; }
                    }
                });
                if (m.code !== undefined && m.quantity !== undefined) { h = i; map = m; }
            }
            if (h < 0) return setErr('pick-error', 'Không tìm thấy hàng tiêu đề có cột “Mã thiết bị” và “Số lượng nhập”. Hãy dùng biểu mẫu.');

            rows = [];
            for (let i = h + 1; i < grid.length; i++) {
                const line = grid[i];
                if (line.every((c) => cellText(c) === '')) continue;
                const r = { row: i + 1 };
                FIELDS.forEach((f) => { r[f] = map[f] === undefined ? '' : cellText(line[map[f]]); });
                rows.push(r);
            }
            if (!rows.length) return setErr('pick-error', 'Tệp không có dòng dữ liệu nào bên dưới hàng tiêu đề.');
            if (rows.length > 1000) return setErr('pick-error', `Tệp có ${rows.length} dòng, vượt giới hạn 1.000 dòng. Hãy tách tệp.`);
            fileName = file.name;
            $('dz-title').textContent = file.name;
            await preview();
        } catch (e) {
            setErr('pick-error', 'Không đọc được tệp. Kiểm tra lại định dạng rồi chọn lại.');
        }
    }

    /* ---------- Xem trước ---------- */
    const TAG = {
        create:  ['Thêm mới', 'badge-success'],
        restock: ['Cộng thêm số lượng', 'badge-neutral'],
        invalid: ['Lỗi · bỏ qua', 'badge-error']
    };
    let lastPreview = null;

    async function preview() {
        const { ok, data } = await api('/api/inventory/import/preview', 'POST', { rows });
        if (!ok || !data.success) return setErr('pick-error', data.message || 'Không kiểm tra được dữ liệu. Vui lòng thử lại.');
        lastPreview = data;
        const s = data.summary;
        $('imp-stats').innerHTML = [
            ['Tổng số dòng', s.total, ''], ['Thiết bị mới', s.create, 'ok'], ['Cộng thêm vào mã đã có', s.restock, ''], ['Dòng lỗi (bỏ qua)', s.invalid, s.invalid ? 'warn' : '']
        ].map(([l, v, c]) => `<div class="inv-stat"><span class="inv-stat-label">${esc(l)}</span><span class="inv-stat-value ${c}">${v}</span></div>`).join('');

        $('imp-body').innerHTML = data.data.map((r) => {
            const [t, cls] = TAG[r.action];
            const name = r.name || (r.existing && r.existing.name) || '—';
            return `<tr class="${r.action === 'invalid' ? 'bad' : ''}">
                <td>${r.row}</td><td><strong>${esc(r.code || '—')}</strong></td><td>${esc(name)}</td>
                <td>${esc(r.category || (r.existing ? '(giữ nguyên)' : '—'))}</td><td>${esc(r.location || (r.existing ? '(giữ nguyên)' : '—'))}</td>
                <td>${r.quantity || '—'}</td><td>${esc(fmtDate(r.received_date))}</td>
                <td><span class="${cls}">${esc(t)}</span>${r.issues.map((x) => `<div class="imp-issue">${esc(x)}</div>`).join('')}</td></tr>`;
        }).join('');

        const good = s.create + s.restock;
        $('btn-commit').textContent = good ? `Nhập kho ${good} dòng hợp lệ` : 'Không có dòng hợp lệ';
        $('btn-commit').disabled = !good;
        setErr('commit-error', '');
        show('step-preview');
    }

    $('btn-commit').addEventListener('click', async () => {
        if (busy) return;
        busy = true; $('btn-commit').disabled = true;
        try {
            const { ok, data } = await api('/api/inventory/import/commit', 'POST', { file_name: fileName, rows });
            if (!ok || !data.success) return setErr('commit-error', data.message || 'Không thể nhập kho lúc này. Vui lòng thử lại.');
            const b = data.batch;
            $('done-title').textContent = `Đã nhập kho · ${b.code}`;
            $('done-text').innerHTML = `<p>Thêm mới <strong>${b.created}</strong> thiết bị, cộng thêm số lượng cho <strong>${b.restock}</strong> thiết bị đã có${b.skipped ? `, bỏ qua <strong>${b.skipped}</strong> dòng lỗi` : ''}.</p>`
                + '<p class="small">Mỗi dòng đã được ghi vào sổ nhập kho và hiện trong lịch sử của thiết bị.</p>';
            show('step-done');
        } finally { busy = false; $('btn-commit').disabled = false; }
    });
    $('btn-back').addEventListener('click', () => { rows = []; $('f-file').value = ''; $('dz-title').textContent = 'Chọn tệp Excel/CSV hoặc kéo thả vào đây'; show('step-pick'); });

    /* ---------- Chọn / kéo thả ---------- */
    const dz = $('dz');
    dz.addEventListener('click', () => $('f-file').click());
    dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('f-file').click(); } });
    ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drag'); }));
    dz.addEventListener('drop', (e) => readFile(e.dataTransfer && e.dataTransfer.files[0]));
    $('f-file').addEventListener('click', (e) => e.stopPropagation());
    $('f-file').addEventListener('change', (e) => readFile(e.target.files[0]));

    (async function init() {
        const { ok, data } = await api('/api/inventory/import/info');
        if (ok && data.success) { categories = data.categories; $('cat-list').textContent = categories.join(', '); }
    })();
})();
