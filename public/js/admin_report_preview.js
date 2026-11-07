/* ===== admin_report_preview.js — trang "Xem trước báo cáo" / xem báo cáo đã hoàn tất =====
   Bản nháp: "Quay lại chỉnh sửa" · "Xuất PDF" (hoàn tất báo cáo rồi mở hộp thoại in của trình duyệt → Lưu thành PDF).
   Báo cáo đã hoàn tất: chỉ xem và xuất lại PDF. */
(function () {
    'use strict';
    const { esc, fmtDate, api, ICON_CHECK } = window.ReqUtil;
    const RU = window.ReportUtil;
    const $ = (id) => document.getElementById(id);

    const id = Number(new URLSearchParams(location.search).get('id')) || null;
    let report = null;

    const paragraphs = (lines) => lines.map((l) => `<p>${esc(l)}</p>`).join('');

    function paper(r) {
        const d = r.data || {};
        const [s1, s2] = RU.SECTIONS[r.type];
        const period = r.period_from === r.period_to ? fmtDate(r.period_from) : `${fmtDate(r.period_from)} – ${fmtDate(r.period_to)}`;
        const scope = r.type !== 'maintenance' && r.scope !== 'all' ? `<br>Phạm vi: ${esc(d.scope_label || r.scope)}` : '';

        const notes = [];
        if (r.comment) notes.push(`<p>${esc(r.comment)}</p>`);
        if (r.proposal) notes.push(`<p>Đề xuất: ${esc(r.proposal)}</p>`);

        return `
            <div class="rp-letterhead">
                <p class="rp-school">TRƯỜNG THPT BẮC ĐÔNG QUAN</p>
                <p class="rp-room">PHÒNG THỰC HÀNH STEM</p>
            </div>
            <h2 class="rp-doc-title">${esc(RU.DOC_TITLE[r.type])}</h2>
            <p class="rp-meta">Kỳ báo cáo: ${esc(period)}${scope}<br>Người lập: ${esc(r.author || '—')} · Ngày lập: ${esc(fmtDate(r.created_on))}</p>
            <h3 class="rp-h">${esc(s1)}</h3>
            <div class="rp-body"><p>${esc(RU.summaryLine(r.type, d.summary))}</p></div>
            <h3 class="rp-h">${esc(s2)}</h3>
            <div class="rp-body">${paragraphs(RU.detailLines(r.type, d))}</div>
            <h3 class="rp-h">3. Nhận xét &amp; đề xuất</h3>
            <div class="rp-body soft">${notes.length ? notes.join('') : '<p>Chưa có nhận xét hay đề xuất.</p>'}</div>
            <p class="rp-sign">Người lập báo cáo<br>${esc(r.author || '')}</p>`;
    }

    function render() {
        const r = report;
        const draft = r.status === 'draft';
        const title = draft ? 'Xem trước báo cáo' : 'Xem báo cáo';
        $('pv-title').textContent = title;
        $('pv-sub').textContent = `${r.code} · ${r.name} · ${draft ? 'Bản nháp' : 'Đã hoàn tất'}`;
        const crumb = document.getElementById('shell-crumb');
        if (crumb) crumb.textContent = title;
        document.title = `${r.code} - ${r.name}`;   // tên tệp gợi ý khi lưu PDF

        const back = $('btn-back');
        back.textContent = draft ? 'Quay lại chỉnh sửa' : 'Quay lại danh sách';
        back.href = draft ? `/admin/report-new?id=${r.id}` : '/admin/reports';
        $('btn-pdf').disabled = false;
        $('paper').innerHTML = paper(r);
    }

    const printNow = () => setTimeout(() => window.print(), 150);

    function exportPdf() {
        if (!report) return;
        if (report.status !== 'draft') { printNow(); return; }
        // Bản nháp: xuất PDF đồng nghĩa với chốt báo cáo
        window.Dialog.open({
            title: 'Hoàn tất báo cáo?',
            subtitle: `${report.code} sẽ chuyển sang "Đã hoàn tất" và không thể chỉnh sửa nữa.`,
            text: 'Sau khi xác nhận, hộp thoại in sẽ mở. Chọn "Lưu thành PDF" để lưu báo cáo.',
            size: 'sm',
            cancelLabel: 'Quay lại',
            submit: { label: 'Hoàn tất và xuất PDF' },
            onSubmit: async () => {
                const { ok, data } = await api(`/api/reports/${report.id}/complete`, 'POST');
                if (!ok || !data.success) throw new Error(data.message || 'Không thể hoàn tất báo cáo lúc này. Vui lòng thử lại.');
                report.status = 'completed';
                render();
                $('pv-banner').innerHTML = `<div class="alert alert-success">${ICON_CHECK}<div class="alert-title">Đã hoàn tất báo cáo ${esc(report.code)}.</div></div>`;
                printNow();
            }
        });
    }

    async function init() {
        if (!id) { $('paper').innerHTML = '<p class="rp-empty-text">Không tìm thấy báo cáo. Quay lại danh sách để chọn báo cáo.</p>'; $('pv-sub').textContent = ''; return; }
        const { ok, data } = await api(`/api/reports/${id}`);
        if (!ok || !data.success) {
            $('pv-sub').textContent = '';
            $('paper').innerHTML = `<p class="rp-empty-text">${esc(data.message || 'Không tải được báo cáo. Vui lòng thử lại.')}</p>`;
            return;
        }
        report = data.report;
        render();
    }

    $('btn-pdf').addEventListener('click', exportPdf);

    const toTop = $('to-top');
    window.addEventListener('scroll', () => toTop.classList.toggle('show', window.scrollY > 300), { passive: true });
    toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

    init();
})();
