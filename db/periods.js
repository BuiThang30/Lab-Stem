/* ===== Khung tiết học của trường — dùng chung cho Lịch phòng STEM và các nơi cần quy đổi giờ ↔ tiết =====
   Buổi sáng: 5 tiết, tiết 1 bắt đầu 07:00.   Buổi chiều: 4 tiết, tiết 1 bắt đầu 13:30.
   Muốn đổi thời lượng tiết / giờ nghỉ chỉ cần sửa các hằng số bên dưới. */
const LESSON_MIN = 45;                     // 1 tiết = 45 phút
const SHORT_BREAK = 5;                     // nghỉ giữa hai tiết
const LONG_BREAK = 15;                     // ra chơi (thay cho nghỉ ngắn) sau tiết BREAK_AFTER của mỗi buổi
const BREAK_AFTER = 2;

const SESSIONS = [
    { key: 'morning',   label: 'Buổi sáng',  start: '07:00', count: 5 },
    { key: 'afternoon', label: 'Buổi chiều', start: '13:30', count: 4 }
];

const toMin = (hm) => { const [h, m] = String(hm).split(':'); return Number(h) * 60 + Number(m); };
const toHm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

function buildPeriods() {
    const out = [];
    for (const s of SESSIONS) {
        let t = toMin(s.start);
        for (let i = 1; i <= s.count; i++) {
            out.push({
                session: s.key, session_label: s.label, no: i,
                label: `Tiết ${i}`, start: toHm(t), end: toHm(t + LESSON_MIN)
            });
            t += LESSON_MIN + (i === BREAK_AFTER ? LONG_BREAK : SHORT_BREAK);
        }
    }
    return out;
}

const PERIODS = buildPeriods();

/* Các tiết mà khoảng [start, end) chạm vào (so sánh chuỗi HH:MM) */
function periodsOverlapping(start, end) {
    return PERIODS.filter(p => p.start < end && p.end > start);
}

module.exports = { PERIODS, SESSIONS, periodsOverlapping };
