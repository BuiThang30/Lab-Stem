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

    const isNum = (v) => typeof v === 'number';
    const tablesHtml = (tables) => (tables || []).map((t) => `
        <h4 class="rp-th">${esc(t.title)}</h4>
        <div class="rp-table-wrap"><table class="rp-table">
            <thead><tr>${t.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead>
            <tbody>${t.rows.length ? t.rows.map((row) => `<tr>${row.map((c) => `<td${isNum(c) ? ' class="num"' : ''}>${esc(c)}</td>`).join('')}</tr>`).join('')
                : `<tr><td colspan="${t.columns.length}">Không có số liệu trong kỳ báo cáo.</td></tr>`}</tbody>
        </table></div>`).join('');

    function paper(r) {
        const d = r.data || {};
        const [s1, s2] = RU.SECTIONS[r.type];
        const period = r.period_from === r.period_to ? fmtDate(r.period_from) : `${fmtDate(r.period_from)} – ${fmtDate(r.period_to)}`;
        const scope = !RU.NO_SCOPE.includes(r.type) && r.scope !== 'all' ? `<br>Phạm vi: ${esc(d.scope_label || r.scope)}` : '';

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
            <div class="rp-body">${RU.TABLE_TYPES.includes(r.type) ? tablesHtml(d.tables) : paragraphs(RU.detailLines(r.type, d))}</div>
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
        $('btn-xlsx').disabled = false;
        $('btn-send').hidden = draft;
        $('paper').innerHTML = paper(r);
        loadSent();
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

    /* ---------- Xuất Excel (SheetJS, dựng tại trình duyệt) ---------- */
    async function exportXlsx() {
        if (!report) return;
        if (report.type === 'teacher_plan') {   // file Excel dựng sẵn trên máy chủ, đúng như file thống kê gốc
            try {
                const res = await fetch(`/api/reports/${report.id}/export`, { credentials: 'same-origin' });
                if (!res.ok) { let m = 'Không xuất được file Excel.'; try { m = (await res.json()).message || m; } catch (e) { /* giữ thông báo mặc định */ } window.alert(m); return; }
                const url = URL.createObjectURL(await res.blob());
                const a = document.createElement('a'); a.href = url; a.download = 'Thong_ke_so_luong_thiet_bi_theo_giao_vien.xlsx';
                document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
            } catch (e) { window.alert('Không xuất được file Excel. Kiểm tra kết nối rồi thử lại.'); }
            return;
        }
        if (!window.XLSX) { window.alert('Không tải được thư viện Excel. Tải lại trang rồi thử lại.'); return; }
        const r = report, d = r.data || {};
        const period = r.period_from === r.period_to ? fmtDate(r.period_from) : `${fmtDate(r.period_from)} – ${fmtDate(r.period_to)}`;
        const aoa = [['TRƯỜNG THPT BẮC ĐÔNG QUAN'], ['PHÒNG THỰC HÀNH STEM'], [RU.DOC_TITLE[r.type]],
            [`Kỳ báo cáo: ${period}`], [`Người lập: ${r.author || '—'} · Ngày lập: ${fmtDate(r.created_on)}`], [], [RU.summaryLine(r.type, d.summary)], []];
        if (RU.TABLE_TYPES.includes(r.type)) {
            (d.tables || []).forEach((t) => { aoa.push([t.title], t.columns, ...t.rows, []); });
        } else {
            RU.detailLines(r.type, d).forEach((l) => aoa.push([l]));
            aoa.push([]);
        }
        if (r.comment) aoa.push(['Nhận xét', r.comment]);
        if (r.proposal) aoa.push(['Đề xuất', r.proposal]);
        const ws = XLSX.utils.aoa_to_sheet(aoa);
        ws['!cols'] = Array.from({ length: 8 }, (_, i) => ({ wch: i === 1 ? 32 : 18 }));
        const wb = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(wb, ws, 'Bao cao');
        XLSX.writeFile(wb, `${r.code}.xlsx`);
    }

    /* ---------- Gửi cấp trên ---------- */
    const METHOD = { file: 'Nộp tệp (PDF/Excel)', email: 'Email', paper: 'Bản in' };

    async function loadSent() {
        if (!report || report.status === 'draft') { $('pv-sent').hidden = true; return; }
        const { ok, data } = await api(`/api/reports/${report.id}/submissions`);
        const rows = ok && data.success ? data.data : [];
        $('pv-sent').hidden = rows.length === 0;
        $('pv-sent-list').innerHTML = rows.map((s) => `<li><strong>${esc(s.recipient)}</strong> · ${esc(METHOD[s.method] || s.method)}
            <div class="small">${esc(fmtDate((s.sent_at || '').slice(0, 10)))} · ${esc(s.sender || '')}${s.note ? ' · ' + esc(s.note) : ''}</div></li>`).join('');
    }

    function sendUp() {
        if (!report || report.status === 'draft') return;
        window.Dialog.open({
            title: 'Gửi báo cáo cấp trên',
            subtitle: `${report.code} · ${report.name}`,
            text: 'Hệ thống ghi lại lần gửi này trong báo cáo. Hãy xuất PDF/Excel để đính kèm khi gửi. Chọn “Email” sẽ mở ứng dụng thư với tiêu đề và nội dung soạn sẵn.',
            size: 'md',
            fields: [
                { type: 'text', name: 'recipient', label: 'Đơn vị / người nhận', placeholder: 'Vd. Ban giám hiệu, Phòng GD&ĐT', required: true, maxlength: 150 },
                { type: 'radio', name: 'method', label: 'Hình thức gửi', value: 'file', options: Object.entries(METHOD).map(([value, label]) => ({ value, label })) },
                { type: 'textarea', name: 'note', label: 'Ghi chú', rows: 3, maxlength: 500 }
            ],
            cancelLabel: 'Hủy',
            submit: { label: 'Ghi nhận đã gửi' },
            onSubmit: async (v) => {
                const { ok, data } = await api(`/api/reports/${report.id}/submissions`, 'POST', { recipient: v.recipient, method: v.method, note: v.note });
                if (!ok || !data.success) throw new Error(data.message || 'Không ghi nhận được lúc này. Vui lòng thử lại.');
                $('pv-banner').innerHTML = `<div class="alert alert-success">${ICON_CHECK}<div class="alert-title">Đã ghi nhận gửi ${esc(report.code)} cho ${esc(v.recipient)}.</div></div>`;
                loadSent();
                if (v.method === 'email') {
                    const subject = encodeURIComponent(`[Trường THPT Bắc Đông Quan] ${report.name}`);
                    const body = encodeURIComponent(`Kính gửi ${v.recipient},\n\nPhòng thực hành STEM xin gửi báo cáo "${report.name}" (${report.code}).\n${RU.summaryLine(report.type, (report.data || {}).summary)}\n\nBáo cáo chi tiết xem tệp đính kèm.\n\nTrân trọng.`);
                    window.location.href = `mailto:?subject=${subject}&body=${body}`;
                }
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
    $('btn-xlsx').addEventListener('click', exportXlsx);
    $('btn-send').addEventListener('click', sendUp);

    const toTop = $('to-top');
    window.addEventListener('scroll', () => toTop.classList.toggle('show', window.scrollY > 300), { passive: true });
    toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

    init();
})();
