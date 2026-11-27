(function () {
    'use strict';
    const T = window.Teacher, { $, esc, fmtDate } = T;
    let filter = 'all', format = '', page = 1, docs = [], revision = 0, timer;
    async function load(append = false) {
        const current = ++revision;
        const result = await T.request('/api/materials?' + new URLSearchParams({ filter, page, q: $('material-search').value, format }));
        if (current !== revision) return;
        docs = append ? docs.concat(result.data) : result.data;
        $('materials-list').innerHTML = docs.map(T.materialCard).join('') || T.empty('Chưa có tài liệu phù hợp. Bạn có thể đăng tài liệu mới.');
        $('material-count').textContent = `${result.total} tài liệu · Mới nhất trước`;
        $('materials-more').hidden = docs.length >= result.total;
    }
    const refresh = () => { page = 1; T.load(() => load()); };
    document.querySelectorAll('#shell-content [data-filter]').forEach(b => b.addEventListener('click', () => {
        filter = b.dataset.filter; document.querySelectorAll('#shell-content [data-filter]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); refresh();
    }));
    document.querySelectorAll('[data-format]').forEach(b => b.addEventListener('click', () => { format = b.dataset.format; document.querySelectorAll('[data-format]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); refresh(); }));
    $('material-search').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(refresh, 250); });
    $('materials-more').addEventListener('click', async () => { $('materials-more').disabled = true; page++; try { await load(true); } catch (e) { page--; T.message(e.message, true); } finally { $('materials-more').disabled = false; } });
    $('materials-list').addEventListener('click', e => {
        const d = e.target.closest('[data-delete-material]'); if (!d) return;
        const doc = docs.find(m => m.id === Number(d.dataset.deleteMaterial)); if (!doc) return;
        Dialog.open({ title: 'Xóa tài liệu này?', subtitle: doc.title,
            text: 'Tài liệu sẽ bị gỡ khỏi hệ thống, học sinh và giáo viên khác không còn xem hay tải được. Bạn không thể hoàn tác thao tác này.', size: 'md',
            cancelLabel: 'Giữ lại tài liệu', submit: { label: 'Xóa tài liệu', variant: 'danger' },
            onSubmit: async () => {
                await T.request(`/api/materials/${doc.id}`, 'DELETE');
                T.message('Đã xóa tài liệu.');
                refresh();
            } });
    });
    $('materials-list').addEventListener('click', async e => {
        const b = e.target.closest('[data-save]'); if (!b) return;
        b.disabled = true;
        try {
            const saved = b.getAttribute('aria-pressed') !== 'true';
            await T.request(`/api/materials/${b.dataset.save}/save`, 'PUT', { saved });
            const doc = docs.find(m => m.id === Number(b.dataset.save));
            if (doc) doc.saved = saved;
            if (filter === 'saved') refresh(); else { b.setAttribute('aria-pressed', saved); b.setAttribute('aria-label', saved ? 'Bỏ lưu tài liệu' : 'Lưu tài liệu'); }
        } catch (error) { T.message(error.message, true); } finally { b.disabled = false; }
    });
    async function upload() {
        const bookings = (await T.request('/api/bookings/mine')).data.filter(b => b.is_class_schedule && b.status !== 'rejected');
        Dialog.open({ title: 'Đăng tài liệu', subtitle: 'Tải tệp lên hoặc chia sẻ liên kết bài giảng, học liệu.', fields: [
            { type: 'radio', name: 'kind', label: 'Hình thức đăng', value: 'file', options: [{ value: 'file', label: 'Tải tệp lên' }, { value: 'link', label: 'Chia sẻ liên kết' }] },
            { name: 'title', label: 'Tên tài liệu', required: true, maxlength: 200 },
            { type: 'textarea', name: 'description', label: 'Mô tả', maxlength: 2000, rows: 3 },
            { type: 'select', name: 'booking_id', label: 'Gắn vào buổi học', options: [{ value: '', label: 'Không gắn buổi học' }, ...bookings.map(b => ({ value: b.id, label: `${fmtDate(b.usage_date)} · ${b.lesson_name} · ${b.class_name}` }))] },
            { name: 'url', type: 'text', label: 'Liên kết (https://…)', required: true, placeholder: 'https://docs.google.com/…', maxlength: 2000, showIf: { name: 'kind', value: 'link' } },
            { type: 'file', name: 'file', label: 'Tệp tài liệu', showIf: { name: 'kind', value: 'file' },
                accept: ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
                maxSize: 5 * 1024 * 1024, hint: 'PDF, Word, PowerPoint, Excel · Tối đa 5 MB' }
        ], submit: { label: 'Đăng tài liệu' }, onSubmit: async values => {
            if (values.kind === 'link') {
                const url = String(values.url || '').trim();
                if (!/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(url)) throw new Error('Nhập liên kết hợp lệ, bắt đầu bằng http:// hoặc https://.');
                await T.request('/api/materials', 'POST', { title: values.title, description: values.description, booking_id: values.booking_id, url });
                T.message('Đã đăng liên kết.'); refresh(); return;
            }
            const file = values.file;
            if (!file) throw new Error('Vui lòng chọn tệp tài liệu.');
            const content = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(new Error('Không đọc được tệp.')); reader.readAsDataURL(file); });
            await T.request('/api/materials', 'POST', { title: values.title, description: values.description, booking_id: values.booking_id, filename: file.name, content });
            T.message('Đã đăng tài liệu.'); refresh();
        } });
    }
    $('upload-material').addEventListener('click', () => T.load(upload));
    T.load(() => load());
    if (new URLSearchParams(location.search).get('new') === '1') T.load(upload);
})();
