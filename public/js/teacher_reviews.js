(function () {
    'use strict';
    const T = window.Teacher, { $, esc, fmtDate } = T;
    let rows = [], filter = 'pending', selected = Number(new URLSearchParams(location.search).get('id')), dirty = false, saving = false;
    const changeSelection = action => {
        if (saving) return;
        if (!dirty) return action();
        Dialog.open({ title: 'Nhận xét chưa được lưu', text: 'Lưu nháp trước khi chuyển buổi học để giữ nội dung đã nhập.',
            cancelLabel: 'Tiếp tục viết', submit: { label: 'Bỏ thay đổi' }, onSubmit: action });
    };
    function render() {
        dirty = false;
        const completed = rows.filter(b => b.review_status === 'completed').length;
        document.querySelector('[data-filter="pending"]').textContent = `Chưa nhận xét (${rows.length - completed})`;
        document.querySelector('[data-filter="completed"]').textContent = `Đã hoàn tất (${completed})`;
        const filtered = rows.filter(b => (b.review_status === 'completed') === (filter === 'completed'));
        if (!filtered.some(b => b.id === selected)) selected = filtered[0]?.id;
        $('review-list').innerHTML = filtered.map(b => `<button type="button" class="teacher-review-choice" data-review="${b.id}" aria-pressed="${b.id === selected}"><span class="teacher-badge ${b.review_status === 'completed' ? 'completed' : 'draft'}">${b.review_status === 'completed' ? 'Đã hoàn tất' : 'Chưa nhận xét'}</span><strong>${esc(b.lesson_name)}</strong><small>${fmtDate(b.usage_date)} · Lớp ${esc(b.class_name)}</small></button>`).join('') || T.empty(filter === 'completed' ? 'Chưa có nhận xét đã hoàn tất.' : 'Không có buổi học cần nhận xét.');
        const row = filtered.find(b => b.id === selected);
        $('review-form').hidden = !row;
        if (!row) return;
        $('review-title').textContent = row.lesson_name;
        $('review-status').innerHTML = T.badge(row.review_status || 'draft');
        $('review-info').textContent = `${fmtDate(row.usage_date)} · ${row.start_time} – ${row.end_time} · ${row.room_name}`;
        $('review-class').value = row.class_name || '';
        $('review-attendance').value = row.attendance || ''; $('review-content').value = row.content || ''; $('review-comment').value = row.comment || '';
        $('review-incident').value = row.incident_text || ''; $('review-has-incident').checked = Boolean(row.incident_id || row.incident_text);
        $('incident-field').hidden = !$('review-has-incident').checked;
        $('review-error').hidden = true;
        $('review-form').querySelectorAll('input, textarea, button').forEach(el => { el.disabled = row.review_status === 'completed'; });
    }
    async function load() { rows = (await T.request('/api/teacher/reviews')).data; render(); }
    document.querySelectorAll('#shell-content [data-filter]').forEach(b => b.addEventListener('click', () => changeSelection(() => { filter = b.dataset.filter; document.querySelectorAll('#shell-content [data-filter]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); render(); })));
    $('review-list').addEventListener('click', e => { const b = e.target.closest('[data-review]'); if (b && Number(b.dataset.review) !== selected) changeSelection(() => { selected = Number(b.dataset.review); render(); }); });
    $('review-form').addEventListener('input', () => { dirty = true; });
    window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });
    $('review-has-incident').addEventListener('change', () => { $('incident-field').hidden = !$('review-has-incident').checked; });
    $('review-form').addEventListener('submit', async e => {
        e.preventDefault(); $('review-error').hidden = true;
        const status = e.submitter?.value || 'draft';
        if (saving) return;
        saving = true;
        $('review-form').querySelectorAll('input, textarea, button').forEach(el => { el.disabled = true; });
        try {
            const incident = $('review-has-incident').checked ? $('review-incident').value.trim() : '';
            if ($('review-has-incident').checked && !incident) throw new Error('Vui lòng mô tả sự cố để quản lý tiếp nhận.');
            await T.request(`/api/teacher/reviews/${selected}`, 'PUT', { attendance: $('review-attendance').value, content: $('review-content').value, comment: $('review-comment').value, status, incident });
            dirty = false;
            T.message(status === 'draft' ? 'Đã lưu bản nháp nhận xét.' : 'Đã hoàn tất nhận xét buổi học.');
            await load();
        } catch (error) { $('review-error').textContent = error.message; $('review-error').hidden = false; $('review-error').focus(); }
        finally {
            saving = false;
            const locked = rows.find(b => b.id === selected)?.review_status === 'completed';
            $('review-form').querySelectorAll('input, textarea, button').forEach(el => { el.disabled = locked; });
        }
    });
    T.load(load);
})();
