/* ===== mailer.js — Gửi email, tách 2 kênh =====
 *  Kênh "notify" (mặc định) — thông báo thường: duyệt/từ chối yêu cầu, nhắc trả thiết bị, trả lời liên hệ... Ví dụ dùng Gmail:
 *      MAIL_USER=tai-khoan@gmail.com
 *      MAIL_PASS=mat-khau-ung-dung           (Gmail: "Mật khẩu ứng dụng" 16 ký tự, không phải mật khẩu đăng nhập)
 *      MAIL_FROM_NAME=STEM Lab               (tuỳ chọn)  hoặc  MAIL_FROM="Tên <dia-chi@ten-mien.vn>"
 *      MAIL_HOST / MAIL_PORT / MAIL_SECURE   (tuỳ chọn, dùng SMTP khác Gmail)
 *  Kênh "system" — thư hệ thống quan trọng: cấp lại mật khẩu, mã xác thực... Ví dụ dùng Resend:
 *      SYSTEM_MAIL_HOST=smtp.resend.com
 *      SYSTEM_MAIL_PORT=465
 *      SYSTEM_MAIL_SECURE=true
 *      SYSTEM_MAIL_USER=resend
 *      SYSTEM_MAIL_PASS=khoa-api
 *      SYSTEM_MAIL_FROM="STEM Lab <noreply@ten-mien-da-xac-minh.vn>"   (địa chỉ phải thuộc tên miền đã xác minh)
 *    Không cấu hình SYSTEM_MAIL_* thì thư hệ thống đi qua kênh "notify".
 *  Chung:  APP_URL=https://...  (để email có nút mở hệ thống)   MAIL_DRY_RUN=1  (chỉ ghi log, không gửi thật)
 * Chưa cấu hình thì hệ thống vẫn chạy, chỉ không gửi email. Gửi lỗi không làm hỏng nghiệp vụ chính. */
const MAX_QUEUE = 500;          // quá nhiều thư chờ thì bỏ bớt, tránh tràn bộ nhớ khi server không gửi được
const GAP_MS = 400;             // giãn cách giữa các thư để không bị nhà cung cấp chặn
const DELIVER_TIMEOUT_MS = 15000;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const oneLine = s => String(s ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
const validEmail = e => typeof e === 'string' && e.length <= 254 && /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(e);
const env = (prefix, key) => String(process.env[prefix + key] || '').trim();

/* Người gửi của 1 kênh: ưu tiên FROM; không có thì ghép FROM_NAME với USER (dùng cho Gmail) */
function fromAddress(prefix) {
    const clean = v => String(v || '').replace(/[\r\n]+/g, ' ').trim();
    const explicit = clean(process.env[prefix + 'FROM']);
    if (explicit) return explicit;
    const name = clean(process.env[prefix + 'FROM_NAME']).replace(/["<>]/g, '') || 'STEM Lab';
    return `"${name}" <${clean(process.env[prefix + 'USER'])}>`;
}

const PREFIX = { notify: 'MAIL_', system: 'SYSTEM_MAIL_' };
const channels = {};   // { notify: {state, transporter, queue, running, prefix}, system: {...} }

function initChannel(name) {
    if (channels[name]) return channels[name];
    const ch = channels[name] = { state: 'off', transporter: null, queue: [], running: false, prefix: PREFIX[name] };
    let nodemailer;
    try { nodemailer = require('nodemailer'); } catch (e) { console.warn('[mail] Chưa cài nodemailer (npm install) nên không gửi email.'); return ch; }
    if (process.env.MAIL_DRY_RUN === '1') {
        ch.transporter = nodemailer.createTransport({ jsonTransport: true }); ch.state = 'dry';
        console.log(`[mail] Kênh ${name}: chế độ thử (MAIL_DRY_RUN), chỉ ghi log, không gửi thật.`); return ch;
    }
    const p = ch.prefix, user = env(p, 'USER'), pass = String(process.env[p + 'PASS'] || '').replace(/\s+/g, '');   // Gmail hiển thị mật khẩu có dấu cách
    if (!user || !pass) {
        if (name === 'system') console.warn('[mail] Chưa đặt SYSTEM_MAIL_USER / SYSTEM_MAIL_PASS: thư hệ thống sẽ đi qua kênh thông báo.');
        else console.warn('[mail] Chưa đặt MAIL_USER / MAIL_PASS trong .env nên không gửi email.');
        return ch;
    }
    const host = env(p, 'HOST'), port = Number(process.env[p + 'PORT']) || 587;
    const secureEnv = env(p, 'SECURE').toLowerCase();
    const secure = secureEnv ? ['true', '1', 'yes'].includes(secureEnv) : port === 465;   // 465: SSL ngay từ đầu; 587: STARTTLS
    ch.transporter = nodemailer.createTransport(host
        ? { host, port, secure, auth: { user, pass } }
        : { service: env(p, 'SERVICE') || 'gmail', auth: { user, pass } });
    ch.state = 'ready';
    const from = fromAddress(p);
    console.log(`[mail] Kênh ${name === 'system' ? 'hệ thống' : 'thông báo'}: gửi qua ${host || 'Gmail'} (người gửi: ${from}).`);
    if (!/<[^<>\s@]+@[^<>\s@]+>|^[^<>\s@]+@[^<>\s@]+$/.test(from)) console.warn(`[mail] Địa chỉ người gửi của kênh ${name} chưa hợp lệ. Hãy đặt ${p}FROM dạng "Tên <ten@ten-mien.vn>".`);
    return ch;
}

/* Kênh thực sự dùng: "system" chưa cấu hình thì dùng "notify" */
function resolve(name) {
    const ch = initChannel(name === 'system' ? 'system' : 'notify');
    if (ch.state !== 'off') return ch;
    return name === 'system' ? initChannel('notify') : ch;
}
const enabled = (name = 'notify') => resolve(name).state !== 'off';

/* Liên kết tuyệt đối tới trang trong hệ thống ('/student/contact' → APP_URL + path); không có APP_URL thì bỏ qua */
function absUrl(link) {
    const base = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    return base && typeof link === 'string' && link.startsWith('/') ? base + link : '';
}

/* Khung email HTML đơn giản; mọi nội dung người dùng nhập đều được escape */
function layout({ heading, paragraphs = [], quote, code, button }) {
    const p = t => `<p style="margin:0 0 14px;line-height:1.6;white-space:pre-wrap">${esc(t)}</p>`;
    return `<div style="font-family:Arial,Helvetica,sans-serif;background:#f4f5f7;padding:24px">
  <div style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;padding:28px;color:#101828">
    <div style="font-size:13px;font-weight:700;color:#534cd9;margin-bottom:12px">STEM Lab · THPT Bắc Đông Quan</div>
    <h2 style="margin:0 0 16px;font-size:18px">${esc(heading)}</h2>
    ${paragraphs.map(p).join('')}
    ${code ? `<div style="margin:16px 0;padding:14px 16px;background:#f2f2ff;border-radius:8px;font-family:Consolas,Menlo,monospace;font-size:20px;letter-spacing:.06em;font-weight:700;color:#2d2799;text-align:center">${esc(code)}</div>` : ''}
    ${quote ? `<div style="margin:16px 0;padding:12px 14px;border-left:3px solid #c5cad1;background:#f9fafb;color:#475467;font-size:14px;white-space:pre-wrap">${esc(quote)}</div>` : ''}
    ${button ? `<p style="margin:20px 0 0"><a href="${esc(button.url)}" style="background:#534cd9;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;display:inline-block;font-size:14px">${esc(button.label)}</a></p>` : ''}
    <p style="margin:24px 0 0;font-size:12px;color:#667085">Đây là email tự động từ hệ thống quản lý phòng Lab STEM.</p>
  </div></div>`;
}

const buildJob = (ch, { to, subject, text, html, replyTo }) => ({
    from: ch.state === 'dry' ? '"STEM Lab" <no-reply@example.com>' : fromAddress(ch.prefix),
    to, subject: oneLine(subject), text: String(text || '').slice(0, 20000), html, ...(validEmail(replyTo) ? { replyTo } : {})
});

async function pump(ch) {
    if (ch.running) return;
    ch.running = true;
    while (ch.queue.length) {
        const job = ch.queue.shift();
        try {
            const info = await ch.transporter.sendMail(job);
            if (ch.state === 'dry') console.log('[mail:dry]', JSON.stringify({ to: job.to, subject: job.subject, replyTo: job.replyTo }));
            else if (info && info.rejected && info.rejected.length) console.warn('[mail] Địa chỉ bị từ chối:', info.rejected.join(', '));
        } catch (e) { console.error('[mail] Gửi thất bại tới', job.to, '-', e.message); }
        if (ch.queue.length) await new Promise(r => setTimeout(r, GAP_MS));
    }
    ch.running = false;
}

/* Xếp thư vào hàng đợi, trả về ngay (không chờ gửi xong). opts.channel: 'notify' (mặc định) | 'system'.
 * Trả true nếu đã xếp, false nếu không gửi được (chưa cấu hình, email sai...). */
function sendMail(opts) {
    const ch = resolve(opts.channel);
    if (ch.state === 'off' || !validEmail(opts.to)) return false;
    if (ch.queue.length >= MAX_QUEUE) { console.warn('[mail] Hàng đợi đầy, bỏ qua thư tới', opts.to); return false; }
    ch.queue.push(buildJob(ch, opts));
    pump(ch);
    return true;
}

/* Gửi NGAY và chờ kết quả thật (cho thư mà nghiệp vụ phụ thuộc vào việc gửi được, như cấp lại mật khẩu).
 * Trả { ok: true } hoặc { ok: false, reason } với reason: 'disabled' | 'invalid-email' | 'failed'. */
async function deliver(opts) {
    const ch = resolve(opts.channel);
    if (ch.state === 'off') return { ok: false, reason: 'disabled' };
    if (!validEmail(opts.to)) return { ok: false, reason: 'invalid-email' };
    try {
        const info = await Promise.race([ch.transporter.sendMail(buildJob(ch, opts)),
            new Promise((_, rej) => setTimeout(() => rej(new Error('Hết thời gian chờ máy chủ email')), DELIVER_TIMEOUT_MS))]);
        if (info && info.rejected && info.rejected.length) return { ok: false, reason: 'failed' };
        if (ch.state === 'dry') console.log('[mail:dry]', JSON.stringify({ to: opts.to, subject: oneLine(opts.subject), channel: opts.channel || 'notify' }));
        return { ok: true };
    } catch (e) { console.error('[mail] Gửi thất bại tới', opts.to, '-', e.message); return { ok: false, reason: 'failed' }; }
}

module.exports = { sendMail, deliver, enabled, layout, absUrl, validEmail };
