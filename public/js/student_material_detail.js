/* ===== student_material_detail.js — Chi tiết tài liệu (học sinh) =====
 * GET /api/materials/:id · PUT /api/materials/:id/save · /download · /preview (PDF). */
(function () {
    'use strict';
    const T = window.Teacher, { $, esc, fmtDate } = T;
    const row = (label, value) => `<div class="loan-row"><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
    const chip = (text, on) => `<span class="teacher-chip" aria-pressed="${Boolean(on)}">${esc(text)}</span>`;
    const fmtSize = n => n >= 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
    let doc;

    function setSaved(saved) {
        doc.saved = saved;
        const b = $('doc-save');
        b.setAttribute('aria-pressed', String(saved));
        b.textContent = saved ? 'Đã lưu' : 'Lưu tài liệu';
    }

    function preview(d) {
        const lesson = d.lesson_name ? `<h3 class="doc-preview-sub">${esc(d.lesson_name)}</h3>` : '';
        if (d.format === 'PDF') {
            return `<iframe class="doc-frame" src="/api/materials/${d.id}/preview" title="Xem trước ${esc(d.title)}"></iframe>`;
        }
        return `<h2 class="doc-preview-title">${esc(d.title)}</h2>${lesson}
            ${d.description ? `<h4>Mô tả</h4><p>${esc(d.description)}</p>` : ''}
            ${d.purpose ? `<h4>Nội dung buổi học</h4><p>${esc(d.purpose)}</p>` : ''}
            <p class="doc-preview-note">Định dạng ${esc(d.format)} chưa thể xem trước trên trình duyệt. Hãy bấm “Tải xuống” để mở tài liệu.</p>`;
    }

    async function load() {
        const id = Number(new URLSearchParams(location.search).get('id'));
        if (!Number.isInteger(id) || id <= 0) throw new Error('Không tìm thấy tài liệu. Hãy mở tài liệu từ trang Tài liệu.');
        doc = (await T.request(`/api/materials/${id}`)).data;
        const scope = doc.booking_id && doc.class_name ? `Dành cho lớp ${doc.class_name}` : 'Công khai trong trường';

        document.title = `${doc.title} - Chi tiết tài liệu`;
        $('shell-crumb').textContent = doc.title;
        $('doc-title').textContent = doc.title;
        $('doc-subtitle').textContent = [doc.format, doc.author_name, `Cập nhật ${fmtDate(doc.created_at)}`, scope].join(' · ');
        $('doc-chips').innerHTML = (doc.usage_date ? chip(`Buổi học ${fmtDate(doc.usage_date)}`, true) : '')
            + chip(doc.booking_id && doc.class_name ? `Lớp ${doc.class_name}` : 'Công khai', !doc.usage_date);
        $('doc-download').href = `/api/materials/${doc.id}/download`;
        $('doc-info').innerHTML = [
            row('Định dạng', `${doc.format} · ${fmtSize(doc.size)}`),
            row('Người đăng', doc.author_name),
            row('Phạm vi', doc.booking_id && doc.class_name ? `Lớp ${doc.class_name}` : 'Công khai trong trường')
        ].join('');
        $('doc-preview').innerHTML = preview(doc);
        setSaved(Boolean(doc.saved));
        $('doc-body').hidden = false;
    }

    $('doc-save').addEventListener('click', async e => {
        const b = e.currentTarget; b.disabled = true;
        try {
            const saved = !doc.saved;
            await T.request(`/api/materials/${doc.id}/save`, 'PUT', { saved });
            setSaved(saved);
            T.message(saved ? 'Đã lưu tài liệu.' : 'Đã bỏ lưu tài liệu.');
        } catch (error) { T.message(error.message, true); } finally { b.disabled = false; }
    });
    T.load(load);
})();
