/* ===== admin_rooms.js — Quản lý phòng: thêm · sửa · ngừng hoạt động / mở lại · xóa ===== */
(function () {
    'use strict';
    const { esc, api } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);
    let rooms = [], editing = null, busy = false;

    const setError = (m, el) => { const b = $('f-error'); b.textContent = m || ''; b.hidden = !m; if (el) el.focus(); };

    function row(r) {
        const on = r.status !== 'inactive';
        if (editing === r.id) {
            return `<tr>
                <td><input type="text" id="e-name" maxlength="100" value="${esc(r.name)}" aria-label="Tên phòng"></td>
                <td><input type="number" id="e-cap" min="1" max="500" value="${r.capacity == null ? '' : r.capacity}" aria-label="Sức chứa"></td>
                <td colspan="3"><span class="form-error" id="e-error" role="alert" hidden></span></td>
                <td><button type="button" class="btn-primary" data-save="${r.id}">Lưu</button>
                    <button type="button" class="btn-secondary" data-cancel>Hủy</button></td></tr>`;
        }
        return `<tr>
            <td><strong>${esc(r.name)}</strong></td>
            <td>${r.capacity == null ? '—' : r.capacity}</td>
            <td><span class="${on ? 'badge-success' : 'badge-neutral'}">${on ? 'Đang hoạt động' : 'Ngừng hoạt động'}</span></td>
            <td>${r.upcoming}</td><td>${r.total}</td>
            <td><button type="button" class="btn-secondary" data-edit="${r.id}">Sửa</button>
                <button type="button" class="btn-secondary" data-toggle="${r.id}">${on ? 'Ngừng hoạt động' : 'Mở lại'}</button>
                <button type="button" class="btn-danger" data-del="${r.id}">Xóa</button></td></tr>`;
    }

    function render() {
        $('room-body').innerHTML = rooms.length ? rooms.map(row).join('') : '<tr><td colspan="6">Chưa có phòng nào. Hãy thêm phòng đầu tiên.</td></tr>';
        const n = $('e-name'); if (n) n.focus();
    }

    async function load() {
        const { ok, data } = await api('/api/admin/rooms');
        if (!ok || !data.success) { $('room-body').innerHTML = '<tr><td colspan="6">Không tải được danh sách phòng.</td></tr>'; return; }
        rooms = data.data; render();
    }

    $('room-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy) return;
        setError('');
        const name = $('f-name').value.trim();
        if (!name) return setError('Nhập tên phòng.', $('f-name'));
        busy = true; $('btn-save').disabled = true;
        try {
            const { ok, data } = await api('/api/admin/rooms', 'POST', { name, capacity: $('f-capacity').value });
            if (!ok || !data.success) return setError(data.message || 'Không thêm được phòng. Vui lòng thử lại.', $('f-name'));
            $('room-form').reset();
            await load();
        } finally { busy = false; $('btn-save').disabled = false; }
    });

    $('room-body').addEventListener('click', async (e) => {
        const t = e.target.closest('button'); if (!t) return;
        if (t.dataset.edit) { editing = Number(t.dataset.edit); return render(); }
        if (t.hasAttribute('data-cancel')) { editing = null; return render(); }
        if (t.dataset.save) {
            const { ok, data } = await api(`/api/admin/rooms/${t.dataset.save}`, 'PUT', { name: $('e-name').value, capacity: $('e-cap').value });
            if (!ok || !data.success) { const b = $('e-error'); b.textContent = data.message || 'Không lưu được.'; b.hidden = false; return; }
            editing = null; return load();
        }
        const id = Number(t.dataset.toggle || t.dataset.del); if (!id) return;
        const r = rooms.find((x) => x.id === id); if (!r) return;
        if (t.dataset.toggle) {
            const off = r.status !== 'inactive';
            if (off && !window.confirm(`Ngừng hoạt động “${r.name}”? Giáo viên sẽ không đặt được phòng này nữa.`)) return;
            const res = await api(`/api/admin/rooms/${id}`, 'PUT', { status: off ? 'inactive' : 'active' });
            if (!res.ok) return setError(res.data.message || 'Không cập nhật được.');
        } else {
            if (!window.confirm(`Xóa phòng “${r.name}”? Thao tác này không hoàn tác được.`)) return;
            const res = await api(`/api/admin/rooms/${id}`, 'DELETE');
            if (!res.ok) return setError(res.data.message || 'Không xóa được.');
        }
        setError(''); load();
    });

    load();
})();
