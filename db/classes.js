/* ===== Danh sách lớp của trường: khối 10, 11, 12 — mỗi khối có lớp A1 → A14 (10A1…10A14, 11A1…12A14) ===== */
const GRADES = [10, 11, 12];
const PER_GRADE = 14;
const CLASSES = GRADES.flatMap(g => Array.from({ length: PER_GRADE }, (_, i) => `${g}A${i + 1}`));
const CLASS_MESSAGE = 'Lớp không hợp lệ. Chỉ có lớp 10A1–10A14, 11A1–11A14 và 12A1–12A14.';

/* Chuẩn hóa cách viết: "10a1", "10 A1", "10-a01" → "10A1". Trả '' nếu không thuộc danh sách lớp. */
function normalizeClass(raw) {
    const s = String(raw == null ? '' : raw).toUpperCase().replace(/[\s._\-\/]/g, '');
    const m = /^(10|11|12)A0?(\d{1,2})$/.exec(s);
    if (!m) return '';
    const n = Number(m[2]);
    return n >= 1 && n <= PER_GRADE ? `${m[1]}A${n}` : '';
}

module.exports = { CLASSES, GRADES, PER_GRADE, CLASS_MESSAGE, normalizeClass };
