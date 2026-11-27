const db = require('./database');
const { sendMail, layout, absUrl } = require('../services/mailer');

const insertOne = db.prepare(`
    INSERT INTO notifications (user_id, title, content, category, link)
    VALUES (?, ?, ?, ?, ?)
`);

// Mã phiếu hiển thị: formatCode('PD', 31) -> PD-0031
const formatCode = (prefix, id) => `${prefix}-${String(id).padStart(4, '0')}`;

// Email đi kèm thông báo (nếu đã cấu hình MAIL_USER/MAIL_PASS, người nhận có email và không tắt nhận email)
function emailFor(userId, { title, content, link }, preference) {
    if (preference && preference.email === 0) return;
    const u = db.prepare("SELECT email, full_name FROM users WHERE id = ? AND COALESCE(status, 'active') = 'active'").get(userId);
    if (!u || !u.email) return;
    const url = absUrl(link);
    sendMail({ to: u.email, subject: title,
        text: `${content}${url ? '\n\nXem chi tiết: ' + url : ''}`,
        html: layout({ heading: title, paragraphs: [`Xin chào ${u.full_name},`, content], button: url ? { url, label: 'Mở hệ thống' } : null }) });
}

// Gửi cho 1 người. options.email = false để chỉ tạo thông báo trong hệ thống (không gửi email).
function notifyUser(userId, { title, content, category, link = null, email = true }) {
    const preference = db.prepare('SELECT * FROM notification_preferences WHERE user_id = ?').get(userId);
    const key = category === 'Yêu cầu' ? 'requests' : category === 'Lịch dạy' ? 'schedule' : ['Nhắc trả', 'Nhắc nhận xét'].includes(category) ? 'reminders' : null;
    if (preference && key && !preference[key]) return;
    insertOne.run(userId, title, content, category, link);
    if (email) safe(() => emailFor(userId, { title, content, link }, preference));
}

// Gửi cho tất cả admin
function notifyAdmins({ title, content, category, link = null }) {
    const admins = db.prepare("SELECT id FROM users WHERE role = 'admin'").all();
    db.transaction(() => {
        admins.forEach(a => insertOne.run(a.id, title, content, category, link));
    })();
    // Liên kết "contact:<id>" chỉ mở được trong chuông thông báo nên không đưa vào email
    admins.forEach(a => safe(() => emailFor(a.id, { title, content, link: /^\//.test(link || '') ? link : null },
        db.prepare('SELECT * FROM notification_preferences WHERE user_id = ?').get(a.id))));
}

// Gọi an toàn: lỗi thông báo không được làm hỏng nghiệp vụ chính
function safe(fn) {
    try { fn(); } catch (e) { console.error('[notify]', e.message); }
}

module.exports = { notifyUser, notifyAdmins, formatCode, safe };
