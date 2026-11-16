/* ===== admin_year_end.js — Kết thúc năm học: lớp 12 ra trường, lớp 10/11 lên lớp ===== */
(function () {
    'use strict';
    const { esc, api } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);
    let data = null, busy = false;

    const setErr = (m) => { const b = $('ye-error'); b.textContent = m || ''; b.hidden = !m; };
    const refresh = () => { $('ye-run').disabled = busy || !$('ye-confirm').checked || !$('ye-label').value.trim(); };

    function render() {
        $('s-grad').textContent = data.graduating.length;
        $('s-p11').textContent = data.promote11;
        $('s-p10').textContent = data.promote10;
        const notes = [];
        if (data.blocked.length) notes.push(`${data.blocked.length} học sinh lớp 12 còn phiếu chưa trả sẽ được giữ nguyên, bạn xử lý rồi chạy lại.`);
        if (data.invalid.length) notes.push(`${data.invalid.length} học sinh có lớp không hợp lệ sẽ không bị thay đổi.`);
        $('ye-note').textContent = notes.join(' ');
        if (data.last_run) {
            const w = $('ye-warn');
            w.textContent = `Lần chuyển gần nhất: năm học ${data.last_run.label} (${String(data.last_run.created_at).slice(0, 10)}). Chạy lại trong vòng ${data.recent_days} ngày sẽ cho học sinh lên lớp thêm một lần nữa.`;
            w.hidden = false;
        }
        $('ye-grad').innerHTML = data.graduating.length
            ? data.graduating.map((u) => `<tr><td>${esc(u.code || '')}</td><td>${esc(u.full_name)}</td><td>${esc(u.class_name)}</td></tr>`).join('')
            : '<tr><td colspan="3">Không có học sinh lớp 12.</td></tr>';
        $('ye-blocked-card').hidden = !data.blocked.length;
        $('ye-blocked').innerHTML = data.blocked.map((u) => `<tr><td>${esc(u.code || '')}</td><td>${esc(u.full_name)}</td><td>${esc(u.class_name)}</td><td>${u.open_loans}</td></tr>`).join('');
        $('ye-loading').hidden = true; $('ye-main').hidden = false;
    }

    async function load() {
        const { ok, data: d } = await api('/api/admin/accounts/year-end/preview');
        if (!ok || !d.success) { $('ye-loading').textContent = 'Không tải được dữ liệu. Vui lòng tải lại trang.'; return; }
        data = d.data; render();
    }

    $('ye-csv').addEventListener('click', () => {
        const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
        const rows = [['Mã HS', 'Họ và tên', 'Lớp'], ...data.graduating.concat(data.blocked).map((u) => [u.code, u.full_name, u.class_name])];
        const blob = new Blob(['\ufeff' + rows.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
        const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'hoc-sinh-lop-12.csv'; a.click(); URL.revokeObjectURL(a.href);
    });

    $('ye-confirm').addEventListener('change', refresh);
    $('ye-label').addEventListener('input', refresh);

    async function run(force) {
        if (busy) return;
        busy = true; refresh(); setErr('');
        try {
            const { ok, data: d } = await api('/api/admin/accounts/year-end/commit', 'POST', {
                label: $('ye-label').value.trim(), force: !!force,
                expect: { graduating: data.graduating.length, promote10: data.promote10, promote11: data.promote11 }
            });
            if (!ok || !d.success) {
                if (d.code === 'RECENT_RUN' && window.confirm(d.message + '\n\nVẫn tiếp tục?')) { busy = false; return run(true); }
                if (d.code === 'STALE') { await load(); }
                return setErr(d.message || 'Không chuyển được năm học.');
            }
            const r = d.data;
            $('ye-result').innerHTML = [
                `Đã xóa ${r.deleted} tài khoản lớp 12 ra trường`,
                r.locked ? `${r.locked} tài khoản lớp 12 có lịch sử nên được chuyển sang ngừng hoạt động` : '',
                r.skipped ? `${r.skipped} học sinh lớp 12 còn phiếu chưa trả được giữ lại` : '',
                `${r.promoted11} học sinh lớp 11 lên lớp 12, ${r.promoted10} học sinh lớp 10 lên lớp 11`,
                `Bản sao lưu trước khi chạy: db/backups/${r.backup}`
            ].filter(Boolean).map((t) => `<li>${esc(t)}</li>`).join('');
            $('ye-main').hidden = true; $('ye-done').hidden = false;
        } finally { busy = false; refresh(); }
    }
    $('ye-run').addEventListener('click', () => run(false));

    load();
})();
