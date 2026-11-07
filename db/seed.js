/* Dữ liệu mẫu theo thiết kế Figma "STEM Lab" để test chức năng.
 *   node db/seed.js            nạp dữ liệu (từ chối nếu DB đã có dữ liệu thật)
 *   node db/seed.js --reset    XÓA dữ liệu nghiệp vụ cũ rồi nạp lại
 *   node db/seed.js --shift    như trên, nhưng dời mọi ngày để "25/10/2026" (thời điểm trong Figma) = hôm nay
 * Mật khẩu mọi tài khoản mẫu: 123456 (riêng admin giữ nguyên admin123). */
const bcrypt = require('bcrypt');
const db = require('./database');

const RESET = process.argv.includes('--reset');
const SHIFT = process.argv.includes('--shift');

// ---------- Ngày giờ ----------
const FIGMA_NOW = Date.UTC(2026, 9, 25);
const shiftDays = SHIFT ? Math.round((Date.now() - FIGMA_NOW) / 86400000) : 0;
function D(s) {                       // 'YYYY-MM-DD' -> đã dời
    const [y, m, d] = s.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d) + shiftDays * 86400000).toISOString().slice(0, 10);
}
const T = (s, hm = '09:00') => `${D(s)} ${hm}:00`;

// ---------- Kiểm tra / dọn DB ----------
const nonAdmin = db.prepare("SELECT COUNT(*) c FROM users WHERE role != 'admin'").get().c;
if (nonAdmin > 0 && !RESET) {
    console.error('DB đã có dữ liệu. Chạy lại với --reset nếu muốn xóa và nạp lại dữ liệu mẫu.');
    process.exit(1);
}
const WIPE = ['activity_logs', 'account_import_rows', 'account_imports', 'user_sessions', 'notification_preferences',
    'notifications', 'material_saves', 'lesson_reviews', 'forum_reports', 'forum_saves', 'forum_likes', 'forum_comments',
    'forum_posts', 'reports', 'equipment_maintenance', 'equipment_stock_in', 'equipment_incidents', 'room_incidents',
    'borrow_request_items', 'borrow_requests', 'materials', 'room_bookings', 'equipment', 'rooms'];

const slug = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase().replace(/[^a-z0-9]/g, '');
const PASS = bcrypt.hashSync('123456', 10);
const pdf = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n' +
    '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF');
const zip = Buffer.from('PK\u0003\u0004demo');   // đúng chữ ký ZIP để qua parseAttachment, không mở được bằng Office

db.pragma('foreign_keys = OFF');
db.transaction(() => {
    WIPE.forEach(t => db.exec(`DELETE FROM ${t}`));
    db.exec("DELETE FROM users WHERE role != 'admin'");
    db.exec(`DELETE FROM sqlite_sequence WHERE name IN (${WIPE.map(t => `'${t}'`).join(',')}, 'users')`);
    db.exec("UPDATE sqlite_sequence SET seq = 1 WHERE name = 'users'");

    // ---------- Tài khoản ----------
    db.prepare("UPDATE users SET full_name='Cô Thanh', email='thanh.admin@example.edu.vn', code='QT00001', phone='0900000001', bio='Quản lý phòng STEM' WHERE username='admin'").run();
    const addUser = db.prepare(`INSERT INTO users (username,password,role,full_name,class_name,email,code,phone,bio,created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?)`);
    const user = (username, role, name, cls, email, code, phone = null, bio = null) =>
        addUser.run(username, PASS, role, name, cls, email, code, phone, bio, T('2026-09-05', '08:00')).lastInsertRowid;
    const huy = user('gv.huy', 'teacher', 'Thầy Huy', null, 'huy.gv@example.edu.vn', 'GV00001', '0900000002', 'Giáo viên Tin học – STEM');
    const lan = user('gv.lan', 'teacher', 'Cô Lan', null, 'lan.gv@example.edu.vn', 'GV00002');
    const an = user('11a1.nguyenan', 'student', 'Nguyễn An', '11A1', 'an.nguyen@example.edu.vn', 'HS-11A1-0024', '0900000003');
    const minh = user('11a1.tranminh', 'student', 'Trần Minh', '11A1', 'minh.tran@example.edu.vn', 'HS-11A1-0025');
    const ha = user('11a2.leha', 'student', 'Lê Hà', '11A2', null, 'HS-11A2-0007');          // "Chưa cập nhật" email
    const nam = user('12a1.phamnam', 'student', 'Phạm Nam', '12A1', 'nam.pham@example.edu.vn', 'HS-12A1-0011');

    // Bù cho đủ 128 tài khoản (112 học sinh · 16 giáo viên) như màn Quản lý tài khoản
    const ho = ['Nguyễn', 'Trần', 'Lê', 'Phạm', 'Hoàng', 'Vũ', 'Đặng', 'Bùi', 'Đỗ', 'Ngô'];
    const dem = ['Minh', 'Gia', 'Thu', 'Quốc', 'Bảo', 'Ngọc', 'Hải', 'Khánh', 'Thanh', 'Anh'];
    const ten = ['Anh', 'Hân', 'Khoa', 'Linh', 'Phúc', 'Vy', 'Nhi', 'Đạt', 'Mai', 'Tuấn', 'Lâm', 'Châu'];
    const classes = ['10A1', '10A2', '10A3', '11A1', '11A2', '11A3', '12A1', '12A2', '12A3'];
    for (let i = 0; i < 108; i++) {
        const name = `${ho[i % 10]} ${dem[(i * 3) % 10]} ${ten[(i * 7) % 12]}`;
        const cls = classes[i % 9], un = `${cls.toLowerCase()}.${slug(name)}${i}`;
        user(un, 'student', name, cls, `${slug(name)}${i}@example.edu.vn`, `HS${10000 + i}`);
    }
    for (let i = 0; i < 14; i++) {
        const name = `${['Cô', 'Thầy'][i % 2]} ${ten[(i * 5) % 12]}${i}`;
        user(`gv.${slug(name)}`, 'teacher', name, null, `${slug(name)}@example.edu.vn`, `GV${String(i + 3).padStart(5, '0')}`);
    }
    const pref = db.prepare('INSERT INTO notification_preferences (user_id) VALUES (?)');
    [huy, lan, an, minh, ha, nam].forEach(id => pref.run(id));
    db.prepare("INSERT INTO user_sessions (id,user_id,device,ip,last_seen_at) VALUES ('demo-an',?,'Chrome · Windows','127.0.0.1',CURRENT_TIMESTAMP)").run(an);

    // ---------- Phòng + thiết bị ----------
    db.prepare("INSERT INTO rooms (id,name,capacity) VALUES (1,'Phòng STEM 01',40)").run();
    const addEq = db.prepare(`INSERT INTO equipment (id,code,name,category,total_quantity,available_quantity,maintenance_quantity,
        location,description,specs,usage_notes,managed_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,1)`);
    const eq = {};
    [
        ['uno', 1, 'TB-ARD-001', 'Arduino Uno R3', 'Vi điều khiển', 20, 12, 2, 'Tủ A1 · Ngăn 02', 'Bo mạch thực hành Arduino',
            { 'Vi điều khiển': 'ATmega328P', 'Điện áp hoạt động': '5 V', 'Chân digital': '14 chân · 6 PWM', 'Ngõ vào analog': '6', 'Kết nối': 'USB-B · DC jack' }],
        ['nano', 2, 'TB-ARD-002', 'Arduino Nano ESP32', 'Vi điều khiển', 8, 6, 0, 'Tủ A1 · Ngăn 03', 'Bo mạch Arduino có Wi-Fi/Bluetooth', {}],
        ['mega', 3, 'TB-ARD-003', 'Arduino Mega 2560', 'Vi điều khiển', 6, 4, 0, 'Tủ A2 · Ngăn 01', 'Bo mạch nhiều chân cho dự án lớn', {}],
        ['light', 4, 'TB-CB-001', 'Cảm biến ánh sáng', 'Cảm biến', 8, 4, 0, 'Tủ B1 · Ngăn 01', 'Cảm biến cường độ ánh sáng', {}],
        ['hc', 5, 'TB-CB-002', 'Cảm biến HC-SR04', 'Cảm biến', 10, 8, 0, 'Tủ B1 · Ngăn 02', 'Cảm biến siêu âm đo khoảng cách', {}],
        ['wire', 6, 'TB-PK-001', 'Bộ dây nối', 'Phụ kiện', 4, 4, 0, 'Tủ B2 · Ngăn 01', 'Bộ dây nối breadboard', {}],
        ['res', 7, 'TB-PK-002', 'Bộ linh kiện điện trở', 'Phụ kiện', 2, 2, 0, 'Tủ B2 · Ngăn 02', 'Bộ điện trở các giá trị phổ biến', {}],
    ].forEach(([k, id, code, name, cat, tot, av, mt, loc, desc, specs]) => {
        addEq.run(id, code, name, cat, tot, av, mt, loc, desc, JSON.stringify(specs),
            'Ngắt nguồn trước khi thay dây nối. Kiểm tra cực nguồn và không cấp nguồn vượt mức cho phép.');
        eq[k] = id;
    });
    db.prepare("INSERT INTO equipment_stock_in (id,equipment_id,quantity,received_date,source,created_by,created_at) VALUES (10,?,4,?,'Nhà trường tiếp nhận',1,?)")
        .run(eq.uno, D('2026-10-20'), T('2026-10-20', '10:00'));

    // ---------- Phiếu mượn (id = số phiếu để mã PM-00xx khớp Figma) ----------
    const addBr = db.prepare(`INSERT INTO borrow_requests (id,ticket_code,user_id,title,purpose,note,borrow_date,expected_return_date,status,
        created_at,handled_at,handled_by,handed_at,handed_by,returned_at,returned_by,return_note,reject_reason,cancel_reason,cancelled_at,
        handover_signed,return_signed) VALUES (@id,@code,@u,@title,@purpose,@note,@bd,@due,@st,@cr,@hat,@hby,@ha,@hab,@ra,@rby,@rn,@rej,@cr2,@ca,@hs,@rs)`);
    const addIt = db.prepare('INSERT INTO borrow_request_items (request_id,equipment_id,quantity,delivered_qty,delivered_condition,returned_qty,returned_condition) VALUES (?,?,?,?,?,?,?)');
    const loan = (id, u, title, purpose, bd, due, st, created, items, x = {}) => {
        addBr.run({ id, code: 'PM-' + String(id).padStart(4, '0'), u, title, purpose, note: 'Nhóm cần thiết bị để lắp ráp và thử nghiệm trong giờ thực hành.',
            bd: D(bd), due: D(due), st, cr: created, hat: x.hat || null, hby: x.hat ? 1 : null, ha: x.ha || null, hab: x.ha ? 1 : null,
            ra: x.ra || null, rby: x.ra ? 1 : null, rn: x.rn || null, rej: x.rej || null, cr2: x.cancel || null, ca: x.cancel ? created : null,
            hs: x.ha ? 1 : 0, rs: x.ra ? 1 : 0 });
        items.forEach(([e, q]) => {
            const given = x.ha ? q : null, back = x.ra ? q : 0;
            addIt.run(id, eq[e], q, given, given ? 'ok' : null, back, x.ra ? 'ok' : null);
        });
    };
    loan(12, an, 'Xe tự hành', 'Làm quen Arduino', '2026-10-16', '2026-10-18', 'returned', T('2026-10-14', '08:00'), [['uno', 1]],
        { hat: T('2026-10-15', '10:00'), ha: T('2026-10-16', '09:15'), ra: T('2026-10-18', '15:30'), rn: 'Thiết bị được ghi nhận đầy đủ.' });
    loan(10, minh, 'Đèn LED', 'Lắp mạch LED', '2026-10-12', '2026-10-14', 'rejected', T('2026-10-11', '08:00'), [['res', 1]], { hat: T('2026-10-11', '14:00'), rej: 'Thiết bị đang kiểm kê.' });
    loan(11, ha, 'Cảm biến', 'Thử cảm biến', '2026-10-13', '2026-10-15', 'cancelled', T('2026-10-12', '08:00'), [['light', 1]], { cancel: 'Đổi kế hoạch thực hành' });
    loan(16, ha, 'Dây nối', 'Lắp mạch breadboard', '2026-10-20', '2026-10-27', 'borrowing', T('2026-10-19', '08:00'), [['wire', 1]], { hat: T('2026-10-19', '15:00'), ha: T('2026-10-20', '09:00') });
    loan(18, an, 'Bộ cảm biến', 'Đo khoảng cách', '2026-10-20', '2026-10-24', 'overdue', T('2026-10-18', '08:00'), [['light', 2]], { hat: T('2026-10-19', '15:00'), ha: T('2026-10-20', '09:15') });
    loan(20, minh, 'Arduino', 'Thực hành Arduino', '2026-10-22', '2026-10-29', 'borrowing', T('2026-10-21', '08:00'), [['uno', 1]], { hat: T('2026-10-21', '15:00'), ha: T('2026-10-22', '09:00') });
    loan(21, an, 'Mạch điện', 'Dự án xe tự hành', '2026-10-22', '2026-10-28', 'borrowing', T('2026-10-20', '08:00'), [['uno', 1], ['hc', 2], ['wire', 1]], { hat: T('2026-10-21', '15:00'), ha: T('2026-10-22', '09:15') });
    loan(24, an, 'Xe tự hành', 'Lắp ráp xe tự hành tránh vật cản', '2026-10-26', '2026-10-30', 'approved', T('2026-10-23', '09:00'), [['uno', 1], ['hc', 2], ['wire', 2]], { hat: T('2026-10-24', '10:00') });
    loan(27, minh, 'Cảm biến', 'Thí nghiệm cảm biến', '2026-10-27', '2026-10-30', 'pending', T('2026-10-25', '08:30'), [['light', 2]]);
    loan(28, an, 'Xe tự hành', 'Lắp ráp xe tự hành tránh vật cản', '2026-10-26', '2026-10-30', 'pending', T('2026-10-25', '09:20'), [['uno', 1], ['hc', 2], ['wire', 2]]);

    // ---------- Lịch phòng (id = số phiếu PD-00xx) ----------
    const addBk = db.prepare(`INSERT INTO room_bookings (id,room_id,teacher_id,usage_date,start_time,end_time,is_class_schedule,class_name,lesson_name,
        purpose,status,created_at,handled_at,handled_by,handed_at,handed_by,handover_keys,handover_condition,handover_signed,reject_reason)
        VALUES (?,1,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    const book = (id, t, date, s, e, cls, lesson, purpose, st, created, x = {}) =>
        addBk.run(id, t, D(date), s, e, cls, lesson, purpose, st, created, x.h ? created : null, x.h ? 1 : null,
            x.hand || null, x.hand ? 1 : null, x.hand ? 1 : null, x.hand ? 'Phòng sạch, đủ thiết bị' : null, x.hand ? 1 : 0, x.rej || null);
    book(14, huy, '2026-10-14', '08:00', '08:45', '11A1', 'Làm quen cảm biến', 'Thực hành cảm biến', 'finished', T('2026-10-10', '08:00'), { h: 1 });
    book(15, huy, '2026-10-16', '08:00', '08:45', '10A2', 'Lắp ráp robot dò line', 'Thực hành robot', 'approved', T('2026-10-12', '08:00'), { h: 1 });
    book(16, huy, '2026-10-17', '08:00', '08:45', '11A1', 'Thực hành mạch điện', 'Thực hành mạch điện', 'approved', T('2026-10-12', '08:00'), { h: 1 });
    book(17, huy, '2026-10-19', '08:00', '08:45', '11A1', 'Thực hành Arduino cơ bản', 'Dạy thực hành', 'approved', T('2026-10-14', '08:00'), { h: 1 });
    book(18, huy, '2026-10-19', '13:30', '14:15', '10A2', 'Cảm biến ánh sáng', 'Dạy thực hành', 'approved', T('2026-10-14', '08:00'), { h: 1 });
    book(19, huy, '2026-10-20', '08:00', '08:45', '11A1', 'Lập trình cảm biến với Arduino', 'Dạy thực hành Arduino', 'approved', T('2026-10-15', '08:00'), { h: 1 });
    book(20, huy, '2026-10-21', '09:30', '10:15', '10A1', 'Thí nghiệm hóa học', 'Thí nghiệm hóa học', 'pending', T('2026-10-18', '09:00'));
    book(22, lan, '2026-10-22', '13:30', '14:15', '12A1', 'In 3D cơ bản', 'Thực hành in 3D', 'rejected', T('2026-10-18', '09:00'), { rej: 'Trùng lịch bảo trì phòng.', h: 1 });
    book(26, huy, '2026-10-25', '14:45', '15:30', '11A1', 'Lập trình cảm biến với Arduino', 'Dạy thực hành Arduino', 'approved', T('2026-10-21', '09:00'), { h: 1, hand: 1 });
    book(29, huy, '2026-10-26', '08:00', '08:45', '11A1', 'Lập trình cảm biến với Arduino', 'Dạy thực hành Arduino', 'approved', T('2026-10-24', '09:00'), { h: 1 });
    book(31, huy, '2026-10-27', '13:30', '14:15', '11A1', 'Lập trình cảm biến với Arduino', 'Dạy thực hành Arduino', 'pending', T('2026-10-25', '09:20'));
    // Lịch dạy / lịch học đã xác nhận thêm (HS 11A1 thấy các buổi lớp 11A1 vì is_class_schedule = 1)
    [
        // [id, GV, ngày, bắt đầu, kết thúc, lớp, tên buổi]
        [40, lan, '2026-10-19', '08:45', '09:30', '12A1', 'Lập trình Python cho vi điều khiển'],
        [41, lan, '2026-10-20', '09:30', '10:15', '10A1', 'Thiết kế mạch LED'],
        [42, lan, '2026-10-20', '13:30', '14:15', '11A2', 'Cảm biến nhiệt độ'],
        [43, huy, '2026-10-22', '08:00', '08:45', '11A1', 'Đọc dữ liệu cảm biến'],
        [44, lan, '2026-10-22', '09:30', '10:15', '12A2', 'Mô hình nhà thông minh'],
        [45, huy, '2026-10-23', '13:30', '14:15', '10A2', 'Điều khiển động cơ servo'],
        [46, lan, '2026-10-23', '08:00', '08:45', '11A1', 'Ôn tập mạch điện'],
        [47, lan, '2026-10-26', '13:30', '14:15', '11A2', 'Cảm biến siêu âm HC-SR04'],
        [48, huy, '2026-10-28', '08:00', '08:45', '11A1', 'Xe tự hành: lắp ráp khung xe'],
        [49, huy, '2026-10-28', '09:30', '10:15', '10A2', 'Robot dò line nâng cao'],
        [50, lan, '2026-10-29', '08:00', '08:45', '12A1', 'Dự án IoT cơ bản'],
        [51, huy, '2026-10-29', '13:30', '14:15', '11A1', 'Xe tự hành: lập trình tránh vật cản'],
        [52, huy, '2026-10-30', '08:45', '09:30', '12A1', 'In 3D chi tiết xe tự hành'],
        [53, lan, '2026-10-30', '13:30', '14:15', '11A1', 'Báo cáo dự án nhóm'],
    ].forEach(([id, t, date, s, e, cls, lesson]) =>
        book(id, t, date, s, e, cls, lesson, 'Dạy thực hành ' + lesson.toLowerCase(), 'approved', T('2026-10-15', '08:00'), { h: 1 }));

    // ---------- Lịch tuần NÀY và tuần SAU (tính theo ngày chạy seed thật, không bị --shift) ----------
    {
        const now = new Date(), today0 = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
        const monday = today0 - ((new Date(today0).getUTCDay() + 6) % 7) * 86400000;
        const iso = ms => new Date(ms).toISOString().slice(0, 10);
        const clash = db.prepare("SELECT 1 FROM room_bookings WHERE room_id=1 AND usage_date=? AND start_time=? AND status IN ('pending','approved','finished')");
        const ins = db.prepare(`INSERT INTO room_bookings (id,room_id,teacher_id,usage_date,start_time,end_time,is_class_schedule,class_name,lesson_name,purpose,
            status,created_at,handled_at,handled_by,reject_reason,cancel_reason,cancelled_at) VALUES (?,1,?,?,?,?,1,?,?,?,?,?,?,?,?,?,?)`);
        const S = { a: ['08:00', '08:45'], b: ['08:45', '09:30'], c: ['09:30', '10:15'], d: ['13:30', '14:15'], e: ['14:15', '15:00'] };
        // [tuần(0=này,1=sau), thứ(0=T2..4=T6), tiết, GV, lớp, tên buổi, trạng thái]
        const plan = [
            [0, 0, 'a', huy, '11A1', 'Ôn tập cảm biến siêu âm', 'approved'], [0, 0, 'd', lan, '12A1', 'Dự án IoT: kết nối Wi-Fi', 'approved'],
            [0, 1, 'a', lan, '10A2', 'Lắp ráp robot dò line', 'approved'], [0, 1, 'c', huy, '11A1', 'Xe tự hành: kiểm thử cảm biến', 'approved'],
            [0, 2, 'b', huy, '11A2', 'Lập trình điều khiển động cơ', 'approved'], [0, 2, 'd', lan, '10A1', 'Thiết kế mạch LED nâng cao', 'approved'],
            [0, 3, 'a', huy, '11A1', 'Xe tự hành: hiệu chỉnh tốc độ', 'approved'], [0, 3, 'e', lan, '12A2', 'Mô hình nhà thông minh', 'approved'],
            [0, 4, 'a', huy, '11A1', 'Xe tự hành: chạy thử toàn tuyến', 'approved'], [0, 4, 'd', lan, '10A2', 'Tổng kết thực hành tuần', 'approved'],
            [0, 4, 'e', huy, '12A1', 'In 3D vỏ xe tự hành', 'pending'],
            [1, 0, 'a', huy, '11A1', 'Báo cáo dự án xe tự hành', 'approved'], [1, 0, 'c', lan, '11A2', 'Cảm biến nhiệt độ & độ ẩm', 'approved'],
            [1, 1, 'a', lan, '12A1', 'Dự án IoT: gửi dữ liệu lên web', 'approved'], [1, 1, 'd', huy, '10A2', 'Robot dò line: thi đấu nội bộ', 'approved'],
            [1, 2, 'a', huy, '11A1', 'Lập trình Arduino: ngắt ngoài', 'approved'], [1, 2, 'b', lan, '10A1', 'Làm quen breadboard', 'approved'],
            [1, 2, 'd', huy, '12A2', 'Nhà thông minh: cảm biến chuyển động', 'approved'],
            [1, 3, 'a', lan, '11A2', 'Đo khoảng cách bằng HC-SR04', 'approved'], [1, 3, 'c', huy, '11A1', 'Servo & cánh tay robot', 'approved'],
            [1, 3, 'e', lan, '12A1', 'Bảo trì & kiểm kê thiết bị', 'pending'],
            [1, 4, 'a', huy, '11A1', 'Tổng kết chủ đề cảm biến', 'approved'], [1, 4, 'd', lan, '10A2', 'Thực hành LED ma trận', 'pending'],
            [1, 4, 'c', huy, '10A1', 'Thí nghiệm mạch điện', 'rejected'], [1, 3, 'd', lan, '10A1', 'Thực hành quang điện trở', 'cancelled'],
        ];
        let id = 60;
        plan.forEach(([w, dow, slot, t, cls, lesson, st]) => {
            const date = iso(monday + (w * 7 + dow) * 86400000), [s0, e0] = S[slot];
            if (clash.get(date, s0)) return;                       // tránh trùng khung giờ với dữ liệu khác
            const created = `${iso(monday + (w * 7 + dow - 5) * 86400000)} 08:00:00`;
            const handled = st === 'pending' ? null : created;
            ins.run(id++, t, date, s0, e0, cls, lesson, 'Dạy thực hành ' + lesson.toLowerCase(), st, created, handled, handled ? 1 : null,
                st === 'rejected' ? 'Trùng lịch bảo trì phòng.' : null, st === 'cancelled' ? 'Giáo viên đổi kế hoạch.' : null, st === 'cancelled' ? created : null);
        });
    }

    // ---------- Tài liệu (12 của Thầy Huy; HS 11A1 thấy 6) ----------
    const addMat = db.prepare(`INSERT INTO materials (id,author_id,booking_id,title,description,filename,format,content,visibility,class_name,size_bytes,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`);
    [
        ['Hướng dẫn thực hành Arduino', 'Tài liệu chuẩn bị cho buổi thực hành cảm biến.', 'PDF', 'class', '11A1', 29, '2026-10-19'],
        ['Sơ đồ mạch cảm biến siêu âm', 'Sơ đồ nối dây HC-SR04.', 'PDF', 'class', '11A1', 19, '2026-10-18'],
        ['Bảng theo dõi kết quả đo', 'Mẫu ghi dữ liệu đo.', 'XLSX', 'class', '11A1', 26, '2026-10-17'],
        ['Slide cảm biến ánh sáng', 'Bài giảng cảm biến ánh sáng.', 'PPTX', 'school', null, 18, '2026-10-16'],
        ['Nội quy phòng STEM', 'Quy định an toàn phòng thực hành.', 'PDF', 'school', null, null, '2026-10-12'],
        ['Phiếu đánh giá dự án', 'Tiêu chí chấm dự án.', 'DOCX', 'school', null, null, '2026-10-10'],
        ['Robot dò line cơ bản', 'Hướng dẫn lắp robot dò line.', 'PDF', 'class', '10A2', 15, '2026-10-15'],
        ['Bài tập mạch điện', 'Bài tập về mạch điện cơ bản.', 'DOCX', 'class', '11A1', 16, '2026-10-14'],
        ['Kế hoạch dạy học kỳ 1', 'Dùng nội bộ.', 'DOCX', 'private', null, null, '2026-10-08'],
        ['Đề kiểm tra thực hành', 'Dùng nội bộ.', 'PDF', 'private', null, null, '2026-10-07'],
        ['Hướng dẫn in 3D', 'Cho lớp 12A1.', 'PDF', 'class', '12A1', 22, '2026-10-06'],
        ['Bảng điểm thực hành', 'Dùng nội bộ.', 'XLSX', 'private', null, null, '2026-10-05'],
    ].forEach(([title, desc, fmt, vis, cls, bk, date], i) => {
        const ext = fmt.toLowerCase(), buf = fmt === 'PDF' ? pdf : zip;
        addMat.run(i + 1, huy, bk, title, desc, `${slug(title)}.${ext}`, fmt, buf, vis, cls, buf.length * 1000, T(date), T(date));
    });
    db.prepare('UPDATE room_bookings SET material_id = 1, attachment_name = ? WHERE id IN (29, 31)').run('hướng dẫn thực hành arduino.pdf');
    db.prepare("INSERT INTO material_saves (material_id,user_id) VALUES (1,?)").run(an);

    // ---------- Nhận xét buổi học ----------
    db.prepare("INSERT INTO lesson_reviews (booking_id,attendance,content,comment,status,completed_at) VALUES (14,'30/32','Đọc dữ liệu cảm biến','Lớp làm việc tốt','completed',?)").run(T('2026-10-14', '10:00'));
    db.prepare("INSERT INTO lesson_reviews (booking_id,content,comment,status) VALUES (17,'Nạp chương trình mẫu','','draft')").run();

    // ---------- Sự cố & bảo dưỡng ----------
    const addInc = db.prepare(`INSERT INTO equipment_incidents (id,borrow_id,equipment_id,kind,quantity,note,status,created_at,created_by,title,source,result,resolved_at,resolved_by)
        VALUES (?,?,?,?,1,?,?,?,?,?,'user_report',?,?,?)`);
    addInc.run(8, 24, eq.uno, 'malfunction', 'Thiết bị không được nhận diện khi kết nối với máy tính. Cần kiểm tra trước khi cho mượn tiếp.', 'new', T('2026-10-25', '08:10'), an, 'Arduino không nhận kết nối USB', null, null, null);
    addInc.run(7, 12, eq.uno, 'damaged', 'Cháy chân nguồn.', 'resolved', T('2026-10-18', '15:40'), an, 'Arduino cháy chân nguồn', 'Đã thay linh kiện, kiểm tra hoạt động bình thường.', T('2026-10-20', '10:00'), 1);
    addInc.run(9, null, eq.hc, 'safety', 'Dây tín hiệu bị hở lớp cách điện.', 'processing', T('2026-10-24', '09:00'), huy, 'Cảm biến HC-SR04 hở dây', null, null, null);
    db.prepare("INSERT INTO room_incidents (id,booking_id,room_id,category,description,action,status,created_by) VALUES (3,26,1,'Thiết bị phòng','Ổ cắm bàn số 3 lỏng.','Báo bảo trì','new',1)").run();
    db.prepare("INSERT INTO equipment_maintenance (id,title,location,equipment_count,due_date,status,equipment_id,repeat_days,created_by) VALUES (1,'Bảo dưỡng Arduino','Tủ A1',20,?,'new',?,90,1)").run(D('2026-10-30'), eq.uno);
    db.prepare("INSERT INTO equipment_maintenance (id,title,location,equipment_count,due_date,status,result,next_check,created_by,resolved_at) VALUES (2,'Kiểm tra cảm biến','Tủ B1',18,?,'resolved','Hoạt động tốt',?,1,?)")
        .run(D('2026-10-15'), D('2027-01-15'), T('2026-10-15'));

    // ---------- Báo cáo ----------
    const addRp = db.prepare("INSERT INTO reports (id,type,name,period_from,period_to,status,created_by,created_at,completed_at) VALUES (?,?,?,?,?,?,1,?,?)");
    addRp.run(9, 'inventory', 'Kiểm kê tháng 9', D('2026-09-01'), D('2026-09-30'), 'completed', T('2026-09-30'), T('2026-09-30'));
    addRp.run(10, 'stock_in', 'Nhập thiết bị mới', D('2026-10-20'), D('2026-10-20'), 'completed', T('2026-10-20'), T('2026-10-20'));
    addRp.run(11, 'maintenance', 'Bảo dưỡng Arduino', D('2026-10-01'), D('2026-10-31'), 'completed', T('2026-10-23'), T('2026-10-23'));
    addRp.run(12, 'inventory', 'Kiểm kê tháng 10', D('2026-10-01'), D('2026-10-31'), 'draft', T('2026-10-25'), null);

    // ---------- Diễn đàn ----------
    const addTopic = db.prepare('INSERT OR IGNORE INTO forum_topics (name, sort_order) VALUES (?, ?)');
    addTopic.run('Lập trình & cảm biến', 4);
    const addPost = db.prepare('INSERT INTO forum_posts (id,author_id,title,body,topic,status,created_at) VALUES (?,?,?,?,?,?,?)');
    addPost.run(1, huy, 'Kinh nghiệm chuẩn bị buổi thực hành Arduino',
        'Trước buổi thực hành, các nhóm nên kiểm tra dây kết nối và thử nạp chương trình mẫu. Mọi người có cách nào để học sinh bắt đầu nhanh hơn không?',
        'Lập trình & AI', 'visible', new Date(Date.now() - 2 * 3600e3).toISOString().slice(0, 19).replace('T', ' '));
    addPost.run(2, an, 'Thảo luận: Cảm biến chưa trả về dữ liệu ổn định', 'Em dùng HC-SR04 nhưng dữ liệu nhảy liên tục, mọi người giúp em với.', 'Lập trình & cảm biến', 'visible', T('2026-10-24', '19:00'));
    const filler = [['Lập trình & AI', 17], ['Robot & tự động hóa', 11], ['Thiết kế & in 3D', 8]];
    let pid = 3; const authors = [huy, lan, an, minh, ha, nam];
    filler.forEach(([topic, n]) => { for (let i = 1; i <= n; i++, pid++)
        addPost.run(pid, authors[pid % 6], `${topic}: chia sẻ số ${i}`, 'Nội dung bài viết mẫu để test phân trang và bộ lọc chủ đề.', topic, 'visible', T('2026-10-' + String(1 + (pid % 24)).padStart(2, '0'), '10:00')); });
    addPost.run(pid, minh, 'Bài viết vi phạm mẫu', 'Nội dung chưa phù hợp để test kiểm duyệt.', 'Robot & tự động hóa', 'visible', T('2026-10-23', '21:00'));
    db.prepare("INSERT INTO forum_reports (post_id,reporter_id,reason,detail) VALUES (?,?,'Nội dung chưa phù hợp','Có lời lẽ không tôn trọng.')").run(pid, huy);
    const addCm = db.prepare('INSERT INTO forum_comments (post_id,author_id,body,created_at) VALUES (2,?,?,?)');
    addCm.run(huy, 'Em kiểm tra điểm nối GND chung, thử dây nối khác và đọc dữ liệu khi chỉ cắm một cảm biến trước nhé.', new Date(Date.now() - 3600e3).toISOString().slice(0, 19).replace('T', ' '));
    addCm.run(minh, 'Nhóm mình từng gặp do dây cắm lỏng. Bạn thử giữ cố định dây và đo lại nhé.', new Date(Date.now() - 1800e3).toISOString().slice(0, 19).replace('T', ' '));
    db.prepare('INSERT INTO forum_likes (post_id,user_id) VALUES (1,?)').run(an);
    db.prepare('INSERT INTO forum_saves (post_id,user_id) VALUES (1,?)').run(an);

    // ---------- Thông báo ----------
    const addNt = db.prepare('INSERT INTO notifications (user_id,title,content,category,link,is_read,created_at) VALUES (?,?,?,?,?,?,?)');
    const ago = m => new Date(Date.now() - m * 60000).toISOString().slice(0, 19).replace('T', ' ');
    addNt.run(huy, 'Yêu cầu đặt phòng đã được duyệt', 'Phòng STEM 01 · 26/10 · 08:00–08:45.', 'Yêu cầu', '/teacher/schedule', 0, ago(5));
    addNt.run(huy, '2 buổi học cần nhận xét', 'Hoàn tất sổ đầu bài sau buổi dạy.', 'Nhắc nhận xét', '/teacher/reviews', 0, ago(60));
    addNt.run(huy, '2 buổi dạy hôm nay', 'Xem lịch và chuẩn bị cho buổi thực hành.', 'Lịch dạy', '/teacher/schedule', 0, ago(120));
    addNt.run(huy, 'Yêu cầu đặt phòng PD-0022 bị từ chối', 'Trùng lịch bảo trì phòng.', 'Yêu cầu', '/teacher/schedule', 1, ago(2880));
    addNt.run(an, 'Phiếu PM-0024 đã được duyệt', 'Mang xác nhận tới phòng STEM 01 để nhận thiết bị.', 'Yêu cầu', '/student/loans', 0, ago(30));
    addNt.run(an, 'Phiếu PM-0018 đã quá hạn trả', 'Trả bộ cảm biến trước khi mượn tiếp.', 'Nhắc trả', '/student/loans', 0, ago(300));
    addNt.run(an, 'Đã gửi yêu cầu PM-0028', 'Chờ quản lý xét duyệt.', 'Yêu cầu', '/student/loans', 1, ago(1500));
    addNt.run(1, 'Yêu cầu mượn PM-0028 chờ duyệt', 'Nguyễn An · 11A1 · Arduino Uno × 1', 'Yêu cầu', '/admin/requests', 0, ago(20));
    addNt.run(1, 'Yêu cầu phòng PD-0031 chờ duyệt', 'Thầy Huy · 27/10 · 13:30–14:15', 'Yêu cầu', '/admin/requests', 0, ago(25));
    addNt.run(1, 'Báo sự cố SC-0008', 'Arduino không nhận kết nối USB.', 'Sự cố', '/admin/incidents', 0, ago(45));

    // ---------- Nhật ký thiết bị (Chi tiết thiết bị → Lịch sử gần nhất) ----------
    const addLg = db.prepare('INSERT INTO activity_logs (actor_id,action,entity_type,entity_id,equipment_id,summary,created_at) VALUES (?,?,?,?,?,?,?)');
    addLg.run(an, 'incident', 'equipment_incident', 8, eq.uno, 'SC-0008 · Tiếp nhận báo hỏng', T('2026-10-25', '08:10'));
    addLg.run(1, 'approve', 'borrow_request', 24, eq.uno, 'PM-0024 · Duyệt 1 thiết bị', T('2026-10-24', '10:00'));
    addLg.run(1, 'handover', 'borrow_request', 21, eq.uno, 'PM-0021 · Bàn giao 1 thiết bị', T('2026-10-22', '09:15'));
    addLg.run(1, 'stock_in', 'stock_in', 10, eq.uno, 'NK-0010 · Nhập thêm 4 thiết bị', T('2026-10-20', '10:00'));
})();
db.pragma('foreign_keys = ON');

const bad = db.pragma('foreign_key_check');
const n = t => db.prepare(`SELECT COUNT(*) c FROM ${t}`).get().c;
console.log(`Đã nạp: ${n('users')} tài khoản, ${n('equipment')} thiết bị, ${n('borrow_requests')} phiếu mượn, ${n('room_bookings')} lượt đặt phòng, ` +
    `${n('materials')} tài liệu, ${n('forum_posts')} bài diễn đàn, ${n('notifications')} thông báo. Lỗi khóa ngoại: ${bad.length}.`);
console.log('Đăng nhập: admin / admin123 · gv.huy · gv.lan · 11a1.nguyenan · 11a1.tranminh · 11a2.leha · 12a1.phamnam (mật khẩu 123456)');
