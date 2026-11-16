/* ===== admin_inventory_carryover.js — Kế thừa kho sang năm học mới ===== */
(function () {
    'use strict';
    const { esc, api, fmtDate } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);
    const yr = (s) => String(s || '').replace('-', '–');
    let state = null;
    let busy = false;

    const selected = () => [...document.querySelectorAll('#item-body input[type=checkbox]:checked')].map((c) => Number(c.value));

    function updateMeta() {
        const n = selected().length;
        const units = state.items.filter((i) => selected().includes(i.id)).reduce((s, i) => s + i.total, 0);
        $('co-meta').textContent = state.already ? '' : `Đã chọn ${n}/${state.items.length} mã thiết bị · ${units} thiết bị`;
        $('btn-carry').disabled = state.already || n === 0;
        $('chk-all').checked = n === state.items.length && n > 0;
    }

    function render() {
        const s = state;
        $('f-year').innerHTML = s.options.map((y) => `<option value="${y}"${y === s.school_year ? ' selected' : ''}>${yr(y)}${y === s.current_year ? ' (hiện tại)' : ''}</option>`).join('');
        $('year-status').innerHTML = s.already
            ? `<span class="badge-success">Đã kế thừa</span><span>${s.opened.items} mã · ${s.opened.units} thiết bị · ${esc(fmtDate((s.opened.at || '').slice(0, 10)))}</span>`
            : `<span class="badge-neutral">Chưa kế thừa</span><span>Số dư lấy từ kho ngày hôm nay.</span>`;
        $('btn-carry').textContent = `Kế thừa sang năm học ${yr(s.school_year)}`;
        $('btn-carry').hidden = s.already;
        $('chk-all').disabled = s.already;
        $('item-body').innerHTML = s.items.length ? s.items.map((i) => `<tr>
            <td><input type="checkbox" value="${i.id}" checked${s.already ? ' disabled' : ''} aria-label="Chọn ${esc(i.name)}"></td>
            <td><strong>${esc(i.code)}</strong></td><td>${esc(i.name)}</td><td>${esc(i.category || '—')}</td>
            <td>${i.total}</td><td>${i.available}</td><td>${i.borrowing}</td><td>${i.stopped}</td></tr>`).join('')
            : '<tr><td colspan="8">Kho chưa có thiết bị nào để kế thừa.</td></tr>';
        $('year-body').innerHTML = s.years.length ? s.years.map((y) => `<tr>
            <td><strong>${yr(y.school_year)}</strong></td>
            <td>${y.opening_items ? `${y.opening_items} mã · ${y.opening_units} thiết bị` : '—'}</td>
            <td>${y.stock_in_entries ? `${y.stock_in_entries} lượt · ${y.stock_in_units} thiết bị` : '—'}</td>
            <td>${y.opened_at ? esc(fmtDate(y.opened_at.slice(0, 10))) : '—'}</td></tr>`).join('')
            : '<tr><td colspan="4">Chưa có dữ liệu năm học nào.</td></tr>';
        updateMeta();
    }

    async function load(year) {
        const { ok, data } = await api('/api/inventory/carry-over' + (year ? `?school_year=${encodeURIComponent(year)}` : ''));
        if (!ok || !data.success) { $('co-error').textContent = data.message || 'Không tải được dữ liệu.'; $('co-error').hidden = false; return; }
        state = data;
        $('co-error').hidden = true;
        render();
    }

    $('f-year').addEventListener('change', (e) => load(e.target.value));
    $('chk-all').addEventListener('change', (e) => { document.querySelectorAll('#item-body input[type=checkbox]').forEach((c) => { c.checked = e.target.checked; }); updateMeta(); });
    $('item-body').addEventListener('change', updateMeta);

    $('btn-carry').addEventListener('click', async () => {
        if (busy) return;
        const ids = selected();
        const ok0 = window.confirm(`Kế thừa ${ids.length} mã thiết bị sang năm học ${yr(state.school_year)}?\nMỗi năm học chỉ kế thừa được một lần.`);
        if (!ok0) return;
        busy = true; $('btn-carry').disabled = true;
        try {
            const { ok, data } = await api('/api/inventory/carry-over', 'POST', { school_year: state.school_year, equipment_ids: ids });
            if (!ok || !data.success) { $('co-error').textContent = data.message || 'Không thể kế thừa lúc này.'; $('co-error').hidden = false; return; }
            await load(state.school_year);
        } finally { busy = false; }
    });

    load('');
})();
