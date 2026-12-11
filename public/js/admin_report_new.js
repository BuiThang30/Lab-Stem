/* ===== admin_report_new.js — trang "Lập báo cáo" (kiểm kê / bảo dưỡng / nhập kho) =====
   Mở với ?id=… để tiếp tục sửa một bản nháp. Số liệu hệ thống lấy từ /api/reports/live;
   khi lưu, máy chủ chụp lại số liệu và kiểm tra lại toàn bộ dữ liệu gửi lên. */
(function () {
    'use strict';
    const { esc, fmtDate, api } = window.ReqUtil;
    const RU = window.ReportUtil;
    const $ = (id) => document.getElementById(id);

    const params = new URLSearchParams(location.search);
    let reportId = Number(params.get('id')) || null;
    let nameTouched = false;
    let busy = false;
    let seq = 0;
    let linesReady = false;
    let counts = {};          // { [mã thiết bị]: chuỗi số kiểm kê đang nhập }

    const HEAD = {
        inventory: ['Lập báo cáo kiểm kê', 'Đối chiếu số lượng hệ thống với kiểm kê thực tế và ghi rõ chênh lệch.'],
        maintenance: ['Lập báo cáo bảo dưỡng', 'Tổng hợp sự cố và lịch bảo dưỡng phát sinh trong kỳ báo cáo.'],
        stock_in: ['Lập báo cáo nhập kho', 'Tổng hợp các lần nhập thiết bị vào kho trong kỳ báo cáo.'],
        stock_stats: ['Lập báo cáo thống kê thiết bị trong kho', 'Thống kê số lượng thiết bị hiện có theo lĩnh vực và từng mã thiết bị.'],
        movement: ['Lập báo cáo biến động thiết bị', 'Số lượng đầu kỳ, nhập thêm, cho mượn, nhận lại, hỏng/thiếu và cuối kỳ của từng thiết bị.'],
        usage_frequency: ['Lập báo cáo tần suất sử dụng thiết bị', 'Số lượt mượn của từng thiết bị trong kỳ, thiết bị nào dùng nhiều và thiết bị chưa dùng.'],
        room_usage: ['Lập báo cáo lượt sử dụng phòng', 'Số lượt, số tiết và số giờ phòng thực hành STEM đã sử dụng trong kỳ báo cáo.'],
        teacher_usage: ['Lập báo cáo lượt sử dụng của giáo viên', 'Số lượt và số tiết từng giáo viên đã dùng phòng STEM, cùng số lượt mượn thiết bị.'],
        teacher_plan: ['Lập báo cáo thống kê mượn thiết bị theo giáo viên', 'Kỳ trong học kỳ I (01/08–15/01) hoặc II (16/01–31/07) đã có kế hoạch nhập từ file thì xuất đúng như file thống kê; kỳ khác lấy từ phiếu mượn trên web. Xuất Excel cùng một mẫu.']
    };
    const AUTO = {
        maintenance: ['Số liệu sự cố & bảo dưỡng', 'Lấy tự động từ trang Sự cố & bảo dưỡng: các mục báo hoặc giải quyết trong kỳ báo cáo.'],
        stock_in: ['Số liệu nhập kho', 'Lấy tự động từ sổ nhập kho: các lần nhập thiết bị trong kỳ báo cáo.'],
        stock_stats: ['Số liệu thống kê kho', 'Lấy tự động từ kho thiết bị tại thời điểm lập báo cáo (không phụ thuộc kỳ báo cáo).'],
        movement: ['Số liệu biến động', 'Lấy tự động từ sổ nhập kho, phiếu mượn và sự cố thiết bị trong kỳ báo cáo.'],
        usage_frequency: ['Số liệu tần suất sử dụng', 'Lấy tự động từ các phiếu mượn đã bàn giao trong kỳ báo cáo.'],
        room_usage: ['Số liệu sử dụng phòng', 'Lấy tự động từ các buổi dùng phòng đã diễn ra trong kỳ (cùng nguồn với Sổ đầu bài).'],
        teacher_usage: ['Số liệu theo giáo viên', 'Lấy tự động từ các buổi dùng phòng đã diễn ra và phiếu mượn thiết bị của giáo viên trong kỳ.'],
        teacher_plan: ['Số liệu mượn thiết bị', 'Lấy tự động từ các phiếu mượn của giáo viên đã bàn giao trong kỳ báo cáo (chọn bất kỳ khoảng ngày nào).']
    };

    const type = () => $('f-type').value;

    const setError = (msg, input) => {
        const box = $('f-error');
        box.textContent = msg || '';
        box.hidden = !msg;
        document.querySelectorAll('#rp-form [aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
        if (input) { input.setAttribute('aria-invalid', 'true'); input.focus(); }
    };

    /* ---------- Tên mặc định theo loại + kỳ ---------- */
    function autoName() {
        const from = $('f-from').value, to = $('f-to').value;
        const base = RU.TABLE_TYPES.includes(type()) ? `Báo cáo ${RU.TYPE[type()].toLowerCase()}` : `${RU.TYPE[type()]} thiết bị phòng STEM`;
        if (!from || !to) return base;
        if (from.slice(0, 7) === to.slice(0, 7)) return `${base} tháng ${from.slice(5, 7)}/${from.slice(0, 4)}`;
        return `${base} từ ${fmtDate(from)} đến ${fmtDate(to)}`;
    }
    const syncName = () => { if (!nameTouched) $('f-name').value = autoName(); };

    /* ---------- Giao diện theo loại ---------- */
    function applyType() {
        const t = type();
        const [title, desc] = HEAD[t];
        $('pg-title').textContent = title;
        $('pg-desc').textContent = desc;
        const crumb = document.getElementById('shell-crumb');
        if (crumb) crumb.textContent = title;
        document.title = `${title} - Quản trị viên`;

        $('scope-wrap').hidden = RU.NO_SCOPE.includes(t);
        $('sec-inventory').hidden = t !== 'inventory';
        $('sec-auto').hidden = t === 'inventory';
        if (AUTO[t]) { $('auto-title').textContent = AUTO[t][0]; $('auto-hint').textContent = AUTO[t][1]; }
        $('lbl-comment').textContent = t === 'inventory' ? 'Nhận xét & chênh lệch' : 'Nhận xét';
    }

    /* ---------- Số liệu hiện tại ---------- */
    const diffNote = (input) => {
        const v = input.value.trim();
        const sys = Number(input.dataset.system);
        const n = Number(v);
        const note = input.parentElement.querySelector('.rp-diff');
        const off = v !== '' && Number.isInteger(n) && n !== sys;
        input.classList.toggle('rp-changed', off);
        note.textContent = off ? (n > sys ? `Thừa ${n - sys} so với hệ thống` : `Thiếu ${sys - n} so với hệ thống`) : '';
    };

    function renderInventory(items) {
        const box = $('rp-lines');
        if (!items.length) {
            box.innerHTML = '<p class="rp-empty-text">Phạm vi này chưa có thiết bị để kiểm kê.</p>';
            return;
        }
        items.forEach((i) => { if (counts[i.id] === undefined) counts[i.id] = String(i.system); });
        box.innerHTML = items.map((i) => `
            <label class="field"><span>${esc(i.name)} · Hệ thống ${i.system}</span>
                <input type="number" inputmode="numeric" min="0" max="99999" data-id="${i.id}" data-system="${i.system}" value="${esc(counts[i.id])}">
                <span class="rp-diff" aria-live="polite"></span></label>`).join('');
        box.querySelectorAll('input').forEach(diffNote);
    }

    function renderAuto(data) {
        const lines = RU.detailLines(type(), data);
        const MAX = 8;
        const shown = lines.slice(0, MAX).map((l) => `<li>${esc(l)}</li>`).join('');
        const more = lines.length > MAX ? `<li>… và ${lines.length - MAX} mục khác (xem đầy đủ ở bản xem trước)</li>` : '';
        $('rp-auto').innerHTML = `<p class="rp-auto-sum">${esc(RU.summaryLine(type(), data.summary))}</p><ul class="rp-auto-list">${shown}${more}</ul>`;
    }

    async function loadLive() {
        const my = ++seq;
        const from = $('f-from').value, to = $('f-to').value;
        linesReady = false;
        if (!from || !to || from > to) {
            const msg = '<p class="rp-empty-text">Chọn kỳ báo cáo hợp lệ để tải số liệu.</p>';
            $('rp-lines').innerHTML = msg; $('rp-auto').innerHTML = msg;
            return;
        }
        const qs = new URLSearchParams({ type: type(), from, to, scope: $('f-scope').value || 'all' });
        const { ok, data } = await api('/api/reports/live?' + qs);
        if (my !== seq) return;
        if (!ok || !data.success) {
            const msg = `<p class="rp-empty-text">${esc(data.message || 'Không tải được số liệu. Vui lòng thử lại.')}</p>`;
            $('rp-lines').innerHTML = msg; $('rp-auto').innerHTML = msg;
            return;
        }
        if (type() === 'inventory') renderInventory(data.data.items || []);
        else renderAuto(data.data);
        linesReady = true;
    }

    /* ---------- Thu thập + kiểm tra ---------- */
    function collect() {
        const v = {
            type: type(),
            name: $('f-name').value.trim(),
            period_from: $('f-from').value,
            period_to: $('f-to').value,
            scope: RU.NO_SCOPE.includes(type()) ? 'all' : $('f-scope').value || 'all',
            comment: $('f-comment').value.trim(),
            proposal: $('f-proposal').value.trim()
        };
        if (v.type === 'inventory') v.counts = { ...counts };
        return v;
    }

    function validate(v) {
        if (!v.name) return setError('Nhập tên báo cáo.', $('f-name')), false;
        if (!v.period_from) return setError('Chọn ngày bắt đầu kỳ báo cáo.', $('f-from')), false;
        if (!v.period_to) return setError('Chọn ngày kết thúc kỳ báo cáo.', $('f-to')), false;
        if (v.period_from > v.period_to) return setError('Ngày bắt đầu không được sau ngày kết thúc.', $('f-from')), false;
        if (!linesReady) return setError('Số liệu chưa tải xong. Vui lòng đợi trong giây lát hoặc tải lại trang.'), false;
        if (v.type === 'inventory') {
            const inputs = Array.from(document.querySelectorAll('#rp-lines input'));
            if (!inputs.length) return setError('Phạm vi này chưa có thiết bị để kiểm kê.', $('f-scope')), false;
            for (const input of inputs) {
                const raw = input.value.trim();
                const n = Number(raw);
                if (raw === '' || !Number.isInteger(n) || n < 0 || n > 99999) {
                    return setError('Số lượng kiểm kê phải là số nguyên từ 0 đến 99999.', input), false;
                }
            }
        }
        return true;
    }

    async function save() {
        setError('');
        const v = collect();
        if (!validate(v)) return null;
        const { ok, data } = reportId
            ? await api(`/api/reports/${reportId}`, 'PUT', v)
            : await api('/api/reports', 'POST', v);
        if (!ok || !data.success) { setError(data.message || 'Không thể lưu báo cáo lúc này. Vui lòng thử lại.'); return null; }
        reportId = data.id;
        return data;
    }

    async function run(after) {
        if (busy) return;
        busy = true;
        $('btn-draft').disabled = true; $('btn-preview').disabled = true;
        try {
            const saved = await save();
            if (saved) after(saved);
        } finally {
            busy = false;
            $('btn-draft').disabled = false; $('btn-preview').disabled = false;
        }
    }

    /* ---------- Khởi tạo ---------- */
    async function init() {
        const { ok, data: meta } = await api('/api/reports/meta');
        if (!ok || !meta.success) { setError('Không tải được dữ liệu ban đầu. Vui lòng tải lại trang.'); return; }

        let saved = null;
        if (reportId) {
            const r = await api(`/api/reports/${reportId}`);
            if (!r.ok || !r.data.success) {
                setError(r.data.message || 'Không tải được báo cáo này.');
                $('btn-draft').disabled = true; $('btn-preview').disabled = true;
                return;
            }
            saved = r.data.report;
            if (saved.status !== 'draft') { location.replace(`/admin/report-preview?id=${saved.id}`); return; }
            $('btn-delete').hidden = false;
        }

        const cats = meta.categories.slice();
        if (saved && saved.scope !== 'all' && !cats.includes(saved.scope)) cats.push(saved.scope);
        $('f-scope').innerHTML = '<option value="all">Toàn bộ kho thiết bị</option>'
            + cats.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join('');

        if (saved) {
            $('f-type').value = saved.type;
            $('f-from').value = saved.period_from;
            $('f-to').value = saved.period_to;
            $('f-name').value = saved.name;
            $('f-scope').value = saved.scope;
            $('f-comment').value = saved.comment;
            $('f-proposal').value = saved.proposal;
            nameTouched = true;
            ((saved.data && saved.data.items) || []).forEach((i) => { counts[i.id] = String(i.counted); });
            $('shell-crumb') && ($('shell-crumb').textContent = HEAD[saved.type][0]);
        } else {
            const t = params.get('type');
            if (RU.TYPE[t]) $('f-type').value = t;
            $('f-from').value = meta.month_from;
            $('f-to').value = meta.month_to;
        }

        applyType();
        syncName();
        loadLive();
    }

    /* ---------- Sự kiện ---------- */
    $('f-type').addEventListener('change', () => { applyType(); syncName(); loadLive(); });
    ['f-from', 'f-to'].forEach((id) => $(id).addEventListener('change', () => { syncName(); loadLive(); }));
    $('f-scope').addEventListener('change', loadLive);
    $('f-name').addEventListener('input', () => { nameTouched = $('f-name').value.trim() !== ''; });

    $('rp-lines').addEventListener('input', (e) => {
        const input = e.target.closest('input[data-id]');
        if (!input) return;
        counts[input.dataset.id] = input.value;
        input.removeAttribute('aria-invalid');
        diffNote(input);
    });

    $('btn-delete').addEventListener('click', async () => {
        if (!reportId || !window.confirm('Xóa bản nháp này? Thao tác này không hoàn tác được.')) return;
        $('btn-delete').disabled = true;
        const { ok, data } = await api(`/api/reports/${reportId}`, 'DELETE');
        if (!ok || !data.success) { $('btn-delete').disabled = false; setError((data && data.message) || 'Không xóa được bản nháp.'); return; }
        location.href = '/admin/reports';
    });
    $('btn-draft').addEventListener('click', () => run((d) => { location.href = `/admin/reports?saved=${encodeURIComponent(d.code)}`; }));
    $('rp-form').addEventListener('submit', (e) => {
        e.preventDefault();
        run((d) => { location.href = `/admin/report-preview?id=${d.id}`; });
    });

    const toTop = $('to-top');
    window.addEventListener('scroll', () => toTop.classList.toggle('show', window.scrollY > 300), { passive: true });
    toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

    init();
})();
