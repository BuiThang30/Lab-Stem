/* ===== Nhập file Excel "Thống kê số lượng thiết bị theo giáo viên HK I" vào hệ thống =====
 *  Chạy:   node db/import-teaching-plan.js [đường-dẫn-file.xlsx] [--dry-run]
 *          (không truyền file thì dùng docs/data/Thong_ke_so_luong_thiet_bi_theo_giao_vien_HKI.xlsx)
 *  Việc làm:
 *   1) Mỗi sheet môn học (Vật lí, Hóa học, ... Tiếng Anh) → bảng `teaching_plans` (mỗi dòng: giáo viên – lớp – bài – thiết bị – số lượng).
 *      Các sheet "Tổng hợp ..." chỉ là công thức cộng lại nên bỏ qua.
 *   2) Giáo viên chưa có tài khoản → tự tạo (role teacher, mật khẩu 123456, bắt đổi mật khẩu khi đăng nhập đầu tiên).
 *      Giáo viên đã có (trùng họ tên, không phân biệt hoa/thường; dấu phải khớp) → dùng lại, không tạo trùng.
 *   3) Chạy lại nhiều lần vẫn an toàn: dòng nào đã nhập (cùng môn + STT) thì được cập nhật, không nhân đôi.
 *  --dry-run: chỉ đọc và báo cáo, không ghi gì vào cơ sở dữ liệu. */
const path = require('path');
const fs = require('fs');

try { require('dotenv').config(); } catch (e) { /* không có dotenv thì dùng biến môi trường hệ thống */ }
const XLSX = require('../public/js/vendor/xlsx.full.min.js');   // dùng lại SheetJS có sẵn, không cần cài thêm gói

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const FILE = path.resolve(args.find(a => !a.startsWith('--')) || path.join(__dirname, '..', 'docs', 'data', 'Thong_ke_so_luong_thiet_bi_theo_giao_vien_HKI.xlsx'));
const SCHOOL_YEAR = '2026-2027';
const SEMESTER = 'I';
const DEFAULT_PASSWORD = '123456';
const SKIP_SHEETS = /^Tổng hợp/i;
const REQUIRED = ['STT', 'Giáo viên', 'Khối', 'Lớp phụ trách', 'Số lớp', 'Bài học / chuyên đề', 'Thiết bị', 'HK dự kiến', 'SL cần mượn / lớp', 'Phân loại'];

const plain = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().replace(/\s+/g, ' ').trim();
const text = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const int = v => { const n = Number(v); return v !== null && v !== '' && v !== undefined && Number.isInteger(n) ? n : null; };

if (!fs.existsSync(FILE)) { console.error('Không tìm thấy file:', FILE); process.exit(1); }

/* ---------- 1. Đọc Excel ---------- */
const wb = XLSX.read(fs.readFileSync(FILE), { type: "buffer" });
const plans = [], problems = [];
for (const sheetName of wb.SheetNames) {
    if (SKIP_SHEETS.test(sheetName)) continue;
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: null, raw: true });
    const h = rows.findIndex(r => r && r[0] === 'STT');
    if (h < 0) { problems.push(`Sheet "${sheetName}": không thấy dòng tiêu đề (cột STT) nên bỏ qua.`); continue; }
    const col = Object.fromEntries(rows[h].map((name, i) => [text(name), i]));
    const missing = REQUIRED.filter(c => !(c in col));
    if (missing.length) { problems.push(`Sheet "${sheetName}": thiếu cột ${missing.join(', ')} nên bỏ qua.`); continue; }

    for (let i = h + 1; i < rows.length; i++) {
        const r = rows[i];
        if (!r || r.every(v => v === null || v === '')) continue;
        const at = `${sheetName} dòng ${i + 1}`;
        const teacher = text(r[col['Giáo viên']]), stt = int(r[col['STT']]);
        const grade = int(r[col['Khối']]), classCount = int(r[col['Số lớp']]);
        if (!teacher || stt === null || !grade || !classCount) { problems.push(`${at}: thiếu giáo viên / STT / khối / số lớp nên bỏ qua.`); continue; }
        const qty = int(r[col['SL cần mượn / lớp']]);
        if (qty === null) problems.push(`${at}: ${teacher} – thiếu "SL cần mượn / lớp", vẫn nhập nhưng để trống số lượng (không cộng vào tổng).`);
        plans.push({
            subject: sheetName, stt, teacher, grade,
            classes: text(r[col['Lớp phụ trách']]), class_count: classCount,
            lesson: text(r[col['Bài học / chuyên đề']]), equipment: text(r[col['Thiết bị']]),
            term_plan: text(r[col['HK dự kiến']]),                                  // I · I/II · Cả năm · Linh hoạt
            qty_per_class: qty,
            total_qty: qty === null ? null : classCount * qty,                      // đúng công thức của file: số lớp × SL / lớp
            status: text(r[col['Phân loại']]) === 'HK I dự kiến' ? 'expected' : 'needs_confirm',
            src_row: 'Dòng PC' in col ? int(r[col['Dòng PC']]) : null,                 // cột tham chiếu của file gốc (giữ lại để xuất lại đúng như file)
            src_ref: 'Ô SL danh mục' in col ? text(r[col['Ô SL danh mục']]) || null : null
        });
    }
}
if (!plans.length) { console.error('Không đọc được dòng dữ liệu nào từ file.'); problems.forEach(p => console.error(' -', p)); process.exit(1); }

/* ---------- 2. Ghi vào cơ sở dữ liệu ---------- */
const db = require('./database');
const bcrypt = require('bcrypt');

// Chạy thử: mở giao dịch ngoài cùng rồi ROLLBACK ở cuối nên không để lại gì (kể cả bảng mới)
if (DRY) db.exec('BEGIN');
db.exec(`
    CREATE TABLE IF NOT EXISTS teaching_plans (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        school_year TEXT NOT NULL,
        semester TEXT NOT NULL,
        subject TEXT NOT NULL,                       -- tên sheet / môn: Vật lí, Hóa học, ...
        stt INTEGER NOT NULL,                        -- STT trong sheet của môn
        teacher_id INTEGER REFERENCES users(id),
        teacher_name TEXT NOT NULL,
        grade INTEGER NOT NULL,
        classes TEXT,                                -- "10A1, 10A5"
        class_count INTEGER NOT NULL,
        lesson TEXT,
        equipment TEXT,                              -- danh sách thiết bị, giữ nguyên như trong file
        term_plan TEXT,                              -- HK dự kiến: I · I/II · Cả năm · Linh hoạt
        qty_per_class INTEGER,                       -- NULL = file chưa có số lượng
        total_qty INTEGER,                           -- = class_count × qty_per_class
        status TEXT NOT NULL CHECK( status IN ('expected', 'needs_confirm') ),   -- HK I dự kiến · Cần xác nhận HK I
        src_row INTEGER,                             -- "Dòng PC" trong file gốc
        src_ref TEXT,                                -- "Ô SL danh mục" trong file gốc
        source_file TEXT,
        imported_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        UNIQUE (school_year, semester, subject, stt)
    );
    CREATE INDEX IF NOT EXISTS idx_teaching_plans_teacher ON teaching_plans(teacher_id, subject);
`);
// Bảng đã tạo từ lần nhập trước (chưa có 2 cột tham chiếu) thì bổ sung
const have = new Set(db.prepare('PRAGMA table_info(teaching_plans)').all().map((c) => c.name));
if (!have.has('src_row')) db.exec('ALTER TABLE teaching_plans ADD COLUMN src_row INTEGER');
if (!have.has('src_ref')) db.exec('ALTER TABLE teaching_plans ADD COLUMN src_ref TEXT');

// Nhận diện giáo viên: GIỮ dấu (Hương ≠ Hường là hai người khác nhau), chỉ bỏ qua hoa/thường và khoảng trắng thừa
const normName = n => text(n).normalize('NFC').toLowerCase();
const teachers = new Map(db.prepare("SELECT id, full_name FROM users WHERE role = 'teacher'").all().map(u => [normName(u.full_name), u.id]));
const usedUsernames = new Set(db.prepare('SELECT username FROM users').all().map(u => u.username.toLowerCase()));
let nextCode = (db.prepare("SELECT MAX(CAST(SUBSTR(code, 3) AS INTEGER)) AS m FROM users WHERE code GLOB 'GV[0-9]*'").get().m || 0) + 1;
const hash = bcrypt.hashSync(DEFAULT_PASSWORD, 10);

function usernameFor(name) {
    const base = 'gv.' + plain(name).replace(/[^a-z0-9]/g, '');
    let u = base, n = 2;
    while (usedUsernames.has(u)) u = base + n++;
    usedUsernames.add(u);
    return u;
}

const stats = { teachersCreated: 0, teachersReused: 0, inserted: 0, updated: 0 };
const created = [], createdKeys = new Set(), reusedKeys = new Set();
const run = db.transaction(() => {
    const addUser = db.prepare(`INSERT INTO users (username, password, role, full_name, code, status, must_change_password)
        VALUES (?, ?, 'teacher', ?, ?, 'active', 1)`);
    const find = db.prepare('SELECT id FROM teaching_plans WHERE school_year = ? AND semester = ? AND subject = ? AND stt = ?');
    const upsert = db.prepare(`
        INSERT INTO teaching_plans (school_year, semester, subject, stt, teacher_id, teacher_name, grade, classes, class_count,
                                    lesson, equipment, term_plan, qty_per_class, total_qty, status, src_row, src_ref, source_file)
        VALUES (@school_year, @semester, @subject, @stt, @teacher_id, @teacher_name, @grade, @classes, @class_count,
                @lesson, @equipment, @term_plan, @qty_per_class, @total_qty, @status, @src_row, @src_ref, @source_file)
        ON CONFLICT (school_year, semester, subject, stt) DO UPDATE SET
            teacher_id = excluded.teacher_id, teacher_name = excluded.teacher_name, grade = excluded.grade, classes = excluded.classes,
            class_count = excluded.class_count, lesson = excluded.lesson, equipment = excluded.equipment, term_plan = excluded.term_plan,
            qty_per_class = excluded.qty_per_class, total_qty = excluded.total_qty, status = excluded.status,
            src_row = excluded.src_row, src_ref = excluded.src_ref,
            source_file = excluded.source_file, imported_at = CURRENT_TIMESTAMP`);

    for (const p of plans) {
        const key = normName(p.teacher);
        let id = teachers.get(key);
        if (id) { if (!createdKeys.has(key) && !reusedKeys.has(key)) { reusedKeys.add(key); stats.teachersReused++; } }
        else {
            const username = usernameFor(p.teacher), code = 'GV' + String(nextCode++).padStart(5, '0');
            id = addUser.run(username, hash, p.teacher, code).lastInsertRowid;
            teachers.set(key, id);
            createdKeys.add(key);
            created.push({ id, name: p.teacher, username, code });
            stats.teachersCreated++;
        }
        const existed = !!find.get(SCHOOL_YEAR, SEMESTER, p.subject, p.stt);
        upsert.run({ ...p, school_year: SCHOOL_YEAR, semester: SEMESTER, teacher_id: id, teacher_name: p.teacher, source_file: path.basename(FILE) });
        existed ? stats.updated++ : stats.inserted++;
    }
});
run();
if (DRY) db.exec('ROLLBACK');

/* ---------- 3. Báo cáo ---------- */
const bySubject = {};
for (const p of plans) {
    const s = bySubject[p.subject] ||= { rows: 0, expected: 0, confirm: 0, noQty: 0 };
    s.rows++; if (p.total_qty === null) s.noQty++; else if (p.status === 'expected') s.expected += p.total_qty; else s.confirm += p.total_qty;
}
console.log(`${DRY ? '[CHẠY THỬ – chưa ghi gì] ' : ''}File: ${path.basename(FILE)}`);
console.table(bySubject);
console.log(`Dòng nhu cầu: ${plans.length} (mới ${stats.inserted}, cập nhật ${stats.updated})`);
console.log(`Giáo viên: ${stats.teachersCreated} tài khoản mới, ${stats.teachersReused} dùng lại tài khoản có sẵn`);
if (created.length) {
    console.log(`Tài khoản giáo viên mới (mật khẩu ${DEFAULT_PASSWORD}, phải đổi khi đăng nhập):`);
    created.forEach(c => console.log(`  ${c.code}  ${c.username.padEnd(28)} ${c.name}`));
}
if (problems.length) { console.log(`Lưu ý (${problems.length}):`); problems.forEach(p => console.log('  -', p)); }
