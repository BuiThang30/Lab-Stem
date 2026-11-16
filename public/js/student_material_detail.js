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

    // Chỉ nhúng các dịch vụ cho phép iframe (Google Drive/Docs/Slides/Sheets, YouTube); còn lại mở ở trang gốc.
    function embedUrl(raw) {
        let u; try { u = new URL(raw); } catch (e) { return ''; }
        if (!/^https?:$/.test(u.protocol)) return '';
        const h = u.hostname.replace(/^www\./, '');
        if (h === 'drive.google.com') {
            const m = u.pathname.match(/\/file\/d\/([^/]+)/) || (u.searchParams.get('id') ? [0, u.searchParams.get('id')] : null);
            if (m) return `https://drive.google.com/file/d/${encodeURIComponent(m[1])}/preview`;
            const f = u.pathname.match(/\/folders\/([^/?]+)/);
            return f ? `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(f[1])}#list` : '';
        }
        if (h === 'docs.google.com') {
            const m = u.pathname.match(/^(\/(?:document|spreadsheets|presentation)\/d\/[^/]+)/);
            return m ? `https://docs.google.com${m[1]}/preview` : '';
        }
        if (h === 'youtube.com' || h === 'm.youtube.com') { const v = u.searchParams.get('v'); return v ? `https://www.youtube.com/embed/${encodeURIComponent(v)}` : ''; }
        if (h === 'youtu.be') { const v = u.pathname.slice(1); return v ? `https://www.youtube.com/embed/${encodeURIComponent(v)}` : ''; }
        return '';
    }

    function preview(d) {
        const lesson = d.lesson_name ? `<h3 class="doc-preview-sub">${esc(d.lesson_name)}</h3>` : '';
        if (d.url) {
            const embed = embedUrl(d.url);
            return embed
                ? `<iframe class="doc-frame" src="${esc(embed)}" title="Xem ${esc(d.title)}" loading="lazy" allow="fullscreen"></iframe>`
                : `<h2 class="doc-preview-title">${esc(d.title)}</h2>${lesson}
                    ${d.description ? `<h4>Mô tả</h4><p>${esc(d.description)}</p>` : ''}
                    <p class="doc-preview-note">Tài liệu này nằm ở trang ngoài và không thể nhúng vào đây. Hãy bấm “Mở trang gốc” để xem.</p>`;
        }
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
        const dl = $('doc-download');
        if (doc.url) { dl.href = doc.url; dl.target = '_blank'; dl.rel = 'noopener noreferrer'; dl.textContent = 'Mở trang gốc'; }
        else dl.href = `/api/materials/${doc.id}/download`;
        $('doc-info').innerHTML = [
            row('Định dạng', doc.url || !doc.size ? doc.format : `${doc.format} · ${fmtSize(doc.size)}`),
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
