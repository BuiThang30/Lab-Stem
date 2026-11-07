const db = require('./database');
const { notifyAdmins, notifyUser, safe } = require('./notify');

// Nhắc phiếu quá hạn trả: mỗi ngày báo admin 1 lần
function checkOverdue() {
    const n = db.prepare(`
        SELECT COUNT(*) AS c FROM borrow_requests
        WHERE status IN ('borrowing', 'overdue')
          AND expected_return_date < date('now', 'localtime')
    `).get().c;
    if (n === 0) return;

    const sentToday = db.prepare(`
        SELECT 1 FROM notifications
        WHERE category = 'Nhắc trả'
          AND user_id IN (SELECT id FROM users WHERE role = 'admin')
          AND date(created_at, 'localtime') = date('now', 'localtime')
        LIMIT 1
    `).get();
    if (sentToday) return;

    notifyAdmins({
        title: `${n} phiếu đã quá hạn trả`,
        content: 'Kiểm tra danh sách đang mượn để xử lý.',
        category: 'Nhắc trả',
        link: '/admin/handoffs'
    });
}

// Nhắc riêng giáo viên, tối đa một thông báo mỗi loại trong ngày.
function checkTeacherReminders() {
    const groups = db.prepare(`
        SELECT br.user_id, 'Nhắc trả' AS category, COUNT(*) AS n FROM borrow_requests br
        JOIN users u ON u.id = br.user_id WHERE u.role IN ('teacher', 'admin')
        AND br.status IN ('borrowing', 'overdue') AND br.expected_return_date <= date('now', '+7 hours') GROUP BY br.user_id
        UNION ALL
        SELECT rb.teacher_id, 'Nhắc nhận xét', COUNT(*) FROM room_bookings rb
        JOIN users u ON u.id = rb.teacher_id LEFT JOIN lesson_reviews lr ON lr.booking_id = rb.id
        WHERE u.role IN ('teacher', 'admin') AND rb.is_class_schedule = 1
        AND (rb.status = 'finished' OR (rb.status = 'approved' AND rb.usage_date || ' ' || rb.end_time <= strftime('%Y-%m-%d %H:%M', 'now', '+7 hours')))
        AND COALESCE(lr.status, 'draft') != 'completed' GROUP BY rb.teacher_id
        UNION ALL
        SELECT rb.teacher_id, 'Lịch dạy', COUNT(*) FROM room_bookings rb JOIN users u ON u.id = rb.teacher_id
        WHERE u.role IN ('teacher', 'admin') AND rb.status = 'approved' AND rb.is_class_schedule = 1
        AND rb.usage_date = date('now', '+7 hours') GROUP BY rb.teacher_id
    `).all();
    const sent = db.prepare("SELECT 1 FROM notifications WHERE user_id = ? AND category = ? AND date(created_at, '+7 hours') = date('now', '+7 hours') LIMIT 1");
    for (const row of groups) {
        if (sent.get(row.user_id, row.category)) continue;
        const lesson = row.category === 'Lịch dạy', review = row.category === 'Nhắc nhận xét';
        notifyUser(row.user_id, { category: row.category,
            title: lesson ? `${row.n} buổi dạy hôm nay` : review ? `${row.n} buổi học cần nhận xét` : `${row.n} phiếu đến hạn trả`,
            content: lesson ? 'Xem lịch và chuẩn bị cho buổi thực hành.' : review ? 'Hoàn tất sổ đầu bài sau buổi dạy.' : 'Kiểm tra phiếu mượn và liên hệ quản lý để trả thiết bị.',
            link: lesson ? '/teacher/schedule' : review ? '/teacher/reviews' : '/teacher/equipment?view=borrows' });
    }
}

function start() {
    const run = () => { safe(checkOverdue); safe(checkTeacherReminders); };
    run();
    setInterval(run, 60 * 60 * 1000); // mỗi giờ
}

module.exports = { start, checkOverdue, checkTeacherReminders };
