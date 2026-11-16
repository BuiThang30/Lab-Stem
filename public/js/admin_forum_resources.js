/* ===== admin_forum_resources.js — Tài liệu & liên kết diễn đàn (admin đăng / xóa) ===== */
(function () {
    'use strict';
    const { esc, api, fmtDate } = window.ReqUtil;
    const $ = (id) => document.getElementById(id);
    const MAX = 5 * 1024 * 1024;
    const OK_EXT = /\.(pdf|docx?|xlsx?|pptx?)$/i;

    let kind = 'file', fileData = null, fileName = '', busy = false;

    const setError = (m, el) => { const b = $('f-error'); b.textContent = m || ''; b.hidden = !m; if (el) el.focus(); };
    const size = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';

    function setKind(k) {
        kind = k;
        document.querySelectorAll('[data-kind]').forEach((b) => { const on = b.dataset.kind === k; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
        $('box-file').hidden = k !== 'file';
        $('box-link').hidden = k !== 'link';
        setError('');
    }
    document.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => setKind(b.dataset.kind)));

    /* ---------- Chọn tệp ---------- */
    function pick(file) {
        setError('');
        if (!file) return;
        if (!OK_EXT.test(file.name)) return setError('Tệp phải là PDF, Word, Excel hoặc PowerPoint.');
        if (file.size > MAX) return setError('Tệp tối đa 5 MB.');
        const r = new FileReader();
        r.onload = () => { fileData = String(r.result).split(',')[1] || ''; fileName = file.name; $('dz-title').textContent = `${file.name} · ${size(file.size)}`; };
        r.onerror = () => setError('Không đọc được tệp. Vui lòng chọn lại.');
        r.readAsDataURL(file);
    }
    const dz = $('dz');
    dz.addEventListener('click', () => $('f-file').click());
    dz.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('f-file').click(); } });
    ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('drag'); }));
    dz.addEventListener('drop', (e) => pick(e.dataTransfer && e.dataTransfer.files[0]));
    $('f-file').addEventListener('click', (e) => e.stopPropagation());
    $('f-file').addEventListener('change', (e) => pick(e.target.files[0]));

    /* ---------- Danh sách ---------- */
    async function load() {
        const { ok, data } = await api('/api/forum/resources');
        if (!ok || !data.success) { $('res-body').innerHTML = '<tr><td colspan="5">Không tải được danh sách.</td></tr>'; return; }
        $('res-body').innerHTML = data.data.length ? data.data.map((r) => `<tr>
            <td><span class="${r.kind === 'link' ? 'badge-neutral' : 'badge-success'}">${r.kind === 'link' ? 'Liên kết' : 'Tệp'}</span></td>
            <td><strong>${esc(r.title)}</strong>${r.description ? `<div class="imp-issue">${esc(r.description)}</div>` : ''}
                <div class="imp-issue">${r.kind === 'link' ? esc(r.url) : esc(r.filename) + ' · ' + size(r.size)}</div></td>
            <td>${esc(r.topic || '—')}</td><td>${esc(fmtDate((r.created_at || '').slice(0, 10)))}</td>
            <td>${r.kind === 'link' ? `<a class="btn-secondary as-link" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">Mở</a>`
                : `<a class="btn-secondary as-link" href="/api/forum/resources/${r.id}/file">Tải về</a>`}
                <button type="button" class="btn-danger" data-del="${r.id}" data-title="${esc(r.title)}">Xóa</button></td></tr>`).join('')
            : '<tr><td colspan="5">Chưa có tài liệu hoặc liên kết nào.</td></tr>';
    }

    $('res-body').addEventListener('click', async (e) => {
        const b = e.target.closest('[data-del]');
        if (!b || !window.confirm(`Xóa “${b.dataset.title}” khỏi diễn đàn?`)) return;
        const { ok, data } = await api(`/api/forum/resources/${b.dataset.del}`, 'DELETE');
        if (!ok) return setError(data.message || 'Không xóa được. Vui lòng thử lại.');
        load();
    });

    /* ---------- Đăng ---------- */
    $('res-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy) return;
        setError('');
        const body = { kind, title: $('f-title').value.trim(), topic: $('f-topic').value.trim(), description: $('f-desc').value.trim() };
        if (!body.title) return setError('Nhập tiêu đề.', $('f-title'));
        if (kind === 'link') {
            body.url = $('f-url').value.trim();
            if (!/^https?:\/\//i.test(body.url)) return setError('Nhập đường dẫn bắt đầu bằng http:// hoặc https://.', $('f-url'));
        } else {
            if (!fileData) return setError('Chọn tệp tài liệu.');
            body.attachment = { name: fileName, data: fileData };
        }
        busy = true; $('btn-save').disabled = true;
        try {
            const { ok, data } = await api('/api/forum/resources', 'POST', body);
            if (!ok || !data.success) return setError(data.message || 'Không đăng được lúc này. Vui lòng thử lại.');
            $('res-form').reset(); fileData = null; fileName = ''; $('dz-title').textContent = 'Chọn tệp hoặc kéo thả vào đây';
            await load();
        } finally { busy = false; $('btn-save').disabled = false; }
    });

    load();
})();
