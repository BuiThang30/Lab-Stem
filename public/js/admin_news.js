/* ===== admin_news.js — Tin tức truyền thông (admin đăng / sửa / ghim / xóa) ===== */
(function () {
    'use strict';
    const { esc, api, fmtDate } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);
    let editingId = null, busy = false, page = 1, rows = new Map();

    const setError = (m, el) => { const b = $('f-error'); b.textContent = m || ''; b.hidden = !m; if (el) el.focus(); };

    function resetForm() {
        editingId = null;
        $('news-form').reset();
        $('form-title').textContent = 'Đăng tin mới';
        $('btn-save').textContent = 'Đăng tin';
        $("btn-cancel").hidden = true;
        $('f-pinned').closest('label').hidden = false;
        $('wrap-notify').hidden = false; $('wrap-email').hidden = false;
        setError('');
    }

    function startEdit(n) {
        editingId = n.id;
        $('f-title').value = n.title; $('f-category').value = n.category; $('f-summary').value = n.summary || '';
        $('f-body').value = n.body; $('f-url').value = n.link_url || '';
        // Ghim và thông báo xử lý riêng (nút Ghim trong bảng; thông báo chỉ khi đăng mới)
        $('f-pinned').closest('label').hidden = true; $('wrap-notify').hidden = true; $('wrap-email').hidden = true;
        $('form-title').textContent = 'Sửa tin'; $('btn-save').textContent = 'Lưu thay đổi'; $('btn-cancel').hidden = false;
        setError('');
        $('news-form').scrollIntoView({ behavior: 'smooth', block: 'start' });
        $('f-title').focus();
    }

    async function load() {
        const { ok, data } = await api('/api/news?page=' + page);
        if (!ok || !data.success) { $('news-body').innerHTML = '<tr><td colspan="4">Không tải được danh sách.</td></tr>'; return; }
        if (!$('f-category').options.length) $('f-category').innerHTML = data.categories.map(c => `<option>${esc(c)}</option>`).join('');
        rows = new Map(data.data.map(n => [String(n.id), n]));
        $('news-body').innerHTML = data.data.length ? data.data.map(n => `<tr>
            <td><span class="badge-neutral">${esc(n.category)}</span></td>
            <td><strong>${n.pinned ? '📌 ' : ''}${esc(n.title)}</strong>${n.summary ? `<div class="imp-issue">${esc(n.summary)}</div>` : ''}
                ${n.link_url ? `<div class="imp-issue">${esc(n.link_url)}</div>` : ''}</td>
            <td>${esc(fmtDate((n.created_at || '').slice(0, 10)))}</td>
            <td><button type="button" class="btn-secondary" data-act="pin" data-id="${n.id}">${n.pinned ? 'Bỏ ghim' : 'Ghim'}</button>
                <button type="button" class="btn-secondary" data-act="edit" data-id="${n.id}">Sửa</button>
                <button type="button" class="btn-danger" data-act="del" data-id="${n.id}">Xóa</button></td></tr>`).join('')
            : '<tr><td colspan="4">Chưa có tin tức nào.</td></tr>';
        const pages = Math.max(1, Math.ceil(data.total / data.page_size));
        const nav = $('pager');
        if (pages <= 1) { nav.hidden = true; nav.innerHTML = ''; return; }
        nav.hidden = false;
        let h = `<button type="button" class="pager-btn" data-page="${page - 1}"${page <= 1 ? ' disabled' : ''}>Trước</button>`;
        for (let p = 1; p <= pages; p++) h += `<button type="button" class="pager-page${p === page ? ' active' : ''}" data-page="${p}">${p}</button>`;
        nav.innerHTML = h + `<button type="button" class="pager-btn" data-page="${page + 1}"${page >= pages ? ' disabled' : ''}>Tiếp</button>`;
    }

    $('pager').addEventListener('click', (e) => {
        const b = e.target.closest('[data-page]'); if (!b || b.disabled) return;
        page = Number(b.dataset.page); load();
    });

    $('news-body').addEventListener('click', async (e) => {
        const b = e.target.closest('[data-act]'); if (!b) return;
        const n = rows.get(b.dataset.id); if (!n) return;
        if (b.dataset.act === 'edit') return startEdit(n);
        if (b.dataset.act === 'pin') {
            const { ok, data } = await api(`/api/news/${n.id}/pin`, 'PUT', { pinned: !n.pinned });
            if (!ok) return setError(data.message || 'Không ghim được tin.');
            return load();
        }
        if (!window.confirm(`Xóa tin “${n.title}”? Người dùng sẽ không còn thấy tin này.`)) return;
        const { ok, data } = await api(`/api/news/${n.id}`, 'DELETE');
        if (!ok) return setError(data.message || 'Không xóa được. Vui lòng thử lại.');
        if (editingId === n.id) resetForm();
        if (rows.size === 1 && page > 1) page--;
        load();
    });

    $('btn-cancel').addEventListener('click', resetForm);

    $('news-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy) return;
        setError('');
        const body = { title: $('f-title').value.trim(), category: $('f-category').value, summary: $('f-summary').value.trim(),
            body: $('f-body').value.trim(), link_url: $('f-url').value.trim() };
        if (!body.title) return setError('Nhập tiêu đề.', $('f-title'));
        if (!body.body) return setError('Nhập nội dung tin.', $('f-body'));
        if (body.link_url && !/^https?:\/\//i.test(body.link_url)) return setError('Nhập đường dẫn bắt đầu bằng http:// hoặc https://.', $('f-url'));
        if (editingId == null) { body.pinned = $('f-pinned').checked; body.notify = $('f-notify').checked; body.email = body.notify && $('f-email').checked; }
        busy = true; $('btn-save').disabled = true;
        try {
            const { ok, data } = editingId == null ? await api('/api/news', 'POST', body) : await api(`/api/news/${editingId}`, 'PUT', body);
            if (!ok || !data.success) return setError(data.message || 'Không lưu được lúc này. Vui lòng thử lại.');
            const wasEdit = editingId != null;
            resetForm(); if (!wasEdit) page = 1;
            await load();
        } finally { busy = false; $('btn-save').disabled = false; }
    });

    load();
})();
