const db = require('./database');

const insertOne = db.prepare(`
    INSERT INTO notifications (user_id, title, content, category, link)
    VALUES (?, ?, ?, ?, ?)
`);

// Mã phiếu hiển thị: formatCode('PD', 31) -> PD-0031
const formatCode = (prefix, id) => `${prefix}-${String(id).padStart(4, '0')}`;

// Gửi cho 1 người
function notifyUser(userId, { title, content, category, link = null }) {
    const preference = db.prepare('SELECT * FROM notification_preferences WHERE user_id = ?').get(userId);
    const key = category === 'Yêu cầu' ? 'requests' : category === 'Lịch dạy' ? 'schedule' : ['Nhắc trả', 'Nhắc nhận xét'].includes(category) ? 'reminders' : null;
    if (preference && key && !preference[key]) return;
    insertOne.run(userId, title, content, category, link);
}

// Gửi cho tất cả admin
function notifyAdmins({ title, content, category, link = null }) {
    const admins = db.prepare("SELECT id FROM users WHERE role = 'admin'").all();
    db.transaction(() => {
        admins.forEach(a => insertOne.run(a.id, title, content, category, link));
    })();
}

// Gọi an toàn: lỗi thông báo không được làm hỏng nghiệp vụ chính
function safe(fn) {
    try { fn(); } catch (e) { console.error('[notify]', e.message); }
}

module.exports = { notifyUser, notifyAdmins, formatCode, safe };
