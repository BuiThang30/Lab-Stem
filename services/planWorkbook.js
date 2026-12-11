/* ===== Xuất Excel báo cáo mượn thiết bị theo giáo viên, trình bày như file "Thống kê số lượng thiết bị theo giáo viên" =====
 *  build(book, tables) → Buffer .xlsx gồm: Tổng hợp môn · Tổng hợp giáo viên · mỗi môn một sheet (cùng tiêu đề, màu, cố định dòng đầu).
 *  book   = data.book của báo cáo (các sheet môn)      tables = data.tables (tables[0] = theo môn, tables[1] = theo giáo viên) */
const ExcelJS = require('exceljs');

const NOTE_PLAN = 'Dự kiến 1 lần mượn/nhóm bài/lớp. Tổng lượt thiết bị = số lớp × SL theo danh mục; không phải số thiết bị vật lý cần mua.';
const NOTE_SUBJECTS = 'HK I dự kiến và nhóm cần xác nhận được tách riêng. Không cộng các ô thiếu số lượng. Công nghệ: cần kiểm tra định hướng môn học.';
const NOTE_LOANS = (b) => `Số liệu từ các phiếu mượn thiết bị của giáo viên đã bàn giao trong ${b.label}. Môn của giáo viên theo bảng kế hoạch đã nhập, chưa có thì xếp "Chưa phân môn". Khối, lớp, số lớp chưa có trên phiếu mượn nên để trống.`;
const C = { navy: 'FF123C56', teal: 'FF176B75', pale: 'FFE6F1F5', green: 'FFE4F4EA', white: 'FFFFFFFF' };
const FONT = 'Calibri';

const fill = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

/* Tiêu đề (dòng 1), ghi chú (dòng 2), tiêu đề cột (dòng 3); dòng 1–3 gộp ô, đóng băng từ dòng 4 */
function head(ws, title, note, columns, widths) {
    const n = columns.length;
    ws.columns = widths.map((w) => ({ width: w }));
    ws.mergeCells(1, 1, 1, n); ws.mergeCells(2, 1, 2, n);
    const t = ws.getCell(1, 1);
    t.value = title; t.font = { name: FONT, size: 15, bold: true, color: { argb: C.white } }; t.fill = fill(C.navy);
    t.alignment = { vertical: 'middle' };
    const d = ws.getCell(2, 1);
    d.value = note; d.font = { name: FONT, size: 11 }; d.fill = fill(C.pale); d.alignment = { vertical: 'middle', wrapText: true };
    for (let c = 2; c <= n; c++) { ws.getCell(1, c).fill = fill(C.navy); ws.getCell(2, c).fill = fill(C.pale); }
    columns.forEach((name, i) => {
        const h = ws.getCell(3, i + 1);
        h.value = name; h.font = { name: FONT, size: 11, bold: true, color: { argb: C.white } }; h.fill = fill(C.teal);
        h.alignment = { vertical: 'middle', wrapText: true };
    });
    ws.getRow(1).height = 30; ws.getRow(2).height = 36; ws.getRow(3).height = 36;
    ws.views = [{ state: 'frozen', ySplit: 3, topLeftCell: 'A4' }];
}

const body = (cell) => { cell.font = { name: FONT, size: 11 }; cell.alignment = { vertical: 'top', wrapText: true }; };

function summarySheet(wb, name, title, note, table, widths, totalRow) {
    const ws = wb.addWorksheet(name);
    head(ws, title, note, table.columns, widths);
    table.rows.forEach((row, i) => {
        const r = ws.getRow(4 + i);
        row.forEach((v, c) => { const cell = r.getCell(c + 1); cell.value = v; body(cell); });
        r.height = 32.1;
        if (totalRow && row[0] === 'TỔNG CỘNG') {
            row.forEach((_, c) => { const cell = r.getCell(c + 1); cell.font = { name: FONT, size: 11, bold: true, color: { argb: C.white } }; cell.fill = fill(C.navy); cell.alignment = undefined; });
            r.height = undefined;
        }
    });
}

async function build(book, tables) {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'THPT Bắc Đông Quan – Phòng thực hành STEM';
    const label = book.label, plan = book.mode === 'plan';
    const noteSub = plan ? NOTE_SUBJECTS : NOTE_LOANS(book), noteTea = plan ? NOTE_PLAN : NOTE_LOANS(book);

    summarySheet(wb, 'Tổng hợp môn', `THPT BẮC ĐÔNG QUAN – TỔNG HỢP THIẾT BỊ ${label}`, noteSub, tables[0], [26, 12, 22, 25, 25, 20], true);
    summarySheet(wb, 'Tổng hợp giáo viên', `TỔNG HỢP THEO GIÁO VIÊN – ${label}`, noteTea, tables[1], [24, 28, 20, 23, 23, 19], false);

    const cols = ['STT', 'Giáo viên', 'Khối', 'Lớp phụ trách', 'Số lớp', 'Bài học / chuyên đề', 'Thiết bị', plan ? 'HK dự kiến' : 'HK', 'SL cần mượn / lớp', 'Tổng lượt thiết bị', 'Phân loại',
        plan ? 'Dòng PC' : 'Mã phiếu', plan ? 'Ô SL danh mục' : 'Ngày mượn → trả'];
    const used = new Set(['Tổng hợp môn', 'Tổng hợp giáo viên']);
    for (const s of book.subjects) {
        let name = s.name.replace(/[\\/?*\[\]:]/g, ' ').slice(0, 31) || 'Môn';
        for (let k = 2; used.has(name); k++) name = `${name.slice(0, 28)} ${k}`;
        used.add(name);
        const ws = wb.addWorksheet(name);
        head(ws, `NHU CẦU MƯỢN THIẾT BỊ – ${s.name.toLocaleUpperCase('vi')} – ${book.term === 'kỳ này' ? label : book.term}`, noteTea, cols, [7, 25, 8, 32, 10, 48, 60, 12, 16, 18, 24, 14, 25]);
        s.rows.forEach((row, i) => {
            const r = ws.getRow(4 + i), n = 4 + i;
            row.forEach((v, c) => {
                const cell = r.getCell(c + 1);
                if (c === 9 && plan) cell.value = { formula: `IF(ISNUMBER(I${n}),E${n}*I${n},"")`, result: v === null ? '' : v };   // Tổng lượt = số lớp × SL (như file gốc)
                else cell.value = v === null || v === '' ? null : v;
                body(cell);
                if (c === 8 || c === 9) cell.fill = fill(C.green);
            });
            r.height = 72;
        });
    }
    return wb.xlsx.writeBuffer();
}

module.exports = { build };
