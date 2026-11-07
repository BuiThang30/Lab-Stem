/* Tệp đính kèm (PDF, Word, Excel, PowerPoint) gửi dạng JSON { name, data: base64 } rồi lưu BLOB trong DB.
 * Dùng cho báo sự cố thiết bị và bài viết diễn đàn. Giới hạn 5 MB, kiểm tra cả đuôi tệp lẫn chữ ký nhị phân. */
const path = require('path');

const MAX_BYTES = 5 * 1024 * 1024;
const OLE = 'd0cf11e0', ZIP = '504b0304';
const TYPES = {
    '.pdf': 'application/pdf',
    '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.ppt': 'application/vnd.ms-powerpoint', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
};
const MAGIC = { '.pdf': '255044462d', '.doc': OLE, '.xls': OLE, '.ppt': OLE, '.docx': ZIP, '.xlsx': ZIP, '.pptx': ZIP };

/* Trả null nếu không đính kèm; ném Error (message tiếng Việt) nếu tệp không hợp lệ */
function parseAttachment(att) {
    if (att == null) return null;
    const name = path.basename(String(att.name || '')).slice(0, 150);
    const ext = path.extname(name).toLowerCase();
    if (!name || !TYPES[ext]) throw new Error('Tệp đính kèm phải là PDF, Word, Excel hoặc PowerPoint.');
    if (typeof att.data !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(att.data)) throw new Error('Không đọc được tệp đính kèm.');
    const bytes = Buffer.from(att.data, 'base64');
    if (!bytes.length || bytes.length > MAX_BYTES) throw new Error('Tệp đính kèm tối đa 5 MB.');
    if (bytes.subarray(0, MAGIC[ext].length / 2).toString('hex') !== MAGIC[ext]) throw new Error('Nội dung tệp không khớp định dạng ' + ext + '.');
    return { name, bytes };
}

function sendAttachment(res, name, bytes) {
    res.setHeader('Content-Type', TYPES[path.extname(name).toLowerCase()] || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(bytes);
}

module.exports = { parseAttachment, sendAttachment };
