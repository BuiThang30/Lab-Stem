const express = require('express');
const router = express.Router();
const db = require('../db/database');
const { isAuthenticated, checkRole } = require('../middlewares/auth');
const { notifyUser, notifyAdmins, formatCode, safe } = require('../db/notify');

// Chỉ Admin được bàn giao / nhận trả
router.use(isAuthenticated, checkRole('admin'));

const TYPES = ['equipment', 'room'];
const TABS = ['pending', 'borrowing', 'history'];
const PAGE_SIZE = 7;
const DELIVER_CONDITIONS = ['ok', 'worn'];
const RETURN_CONDITIONS = ['ok', 'damaged'];
const ROOM_HANDOVER_CONDITIONS = ['ready', 'cleaning'];   // Sẵn sàng sử dụng · Cần dọn nhẹ, vẫn dùng được
const ROOM_RETURN_CONDITIONS = ['tidy', 'untidy'];        // Đã dọn gọn, tắt điện, khóa cửa · Chưa dọn gọn
const MAX_KEYS = 10;

const clean = (v, max) => String(v ?? '').trim().slice(0, max);
const today = () => db.prepare("SELECT date('now', 'localtime') AS d").get().d;
const adminName = (req) => {
    const u = db.prepare('SELECT full_name FROM users WHERE id = ?').get(req.session.user.id);
    return (u && u.full_name) || req.session.user.full_name || '';
};
const fail = (res, status, message) => res.status(status).json({ success: false, message });

/* ---------- Truy vấn dùng chung ---------- */
function getBorrow(id) {
    const r = db.prepare(`
        SELECT br.*, u.full_name, u.role, u.class_name
        FROM borrow_requests br JOIN users u ON u.id = br.user_id
        WHERE br.id = ?
    `).get(id);
    if (!r) return null;
    r.items = db.prepare(`
        SELECT e.id AS equipment_id, e.name, e.status AS equipment_status, e.available_quantity AS available,
               i.quantity AS requested, i.delivered_qty, i.delivered_condition,
               COALESCE(i.returned_qty, 0) AS returned_qty, i.returned_condition
        FROM borrow_request_items i JOIN equipment e ON e.id = i.equipment_id
        WHERE i.request_id = ? ORDER BY e.name
    `).all(id);
    return r;
}

function getRoom(id) {
    return db.prepare(`
        SELECT rb.*, r.name AS room_name, r.status AS room_status, u.full_name, u.role, u.class_name AS user_class
        FROM room_bookings rb
        JOIN rooms r ON r.id = rb.room_id
        JOIN users u ON u.id = rb.teacher_id
        WHERE rb.id = ?
    `).get(id);
}

// Giai đoạn của phiếu: waiting (chờ bàn giao) · active (đang mượn / đang dùng) · done (đã trả) · other
function stageOfBorrow(r) {
    if (r.status === 'approved') return 'waiting';
    if (r.status === 'borrowing' || r.status === 'overdue') return 'active';
    if (r.status === 'returned') return 'done';
    return 'other';
}
function stageOfRoom(b) {
    if (b.status === 'finished') return 'done';
    if (b.status !== 'approved') return 'other';
    return b.handed_at ? 'active' : 'waiting';
}

// Điều kiện SQL theo tab
const BORROW_COND = {
    pending:   "br.status = 'approved'",
    borrowing: "br.status IN ('borrowing', 'overdue')",
    history:   "br.status = 'returned'"
};
const ROOM_COND = {
    pending:   "rb.status = 'approved' AND rb.handed_at IS NULL",
    borrowing: "rb.status = 'approved' AND rb.handed_at IS NOT NULL",
    history:   "rb.status = 'finished'"
};

function counts() {
    const c = (sql) => db.prepare(sql).get().c;
    return {
        pending: c(`SELECT COUNT(*) AS c FROM borrow_requests br WHERE ${BORROW_COND.pending}`)
               + c(`SELECT COUNT(*) AS c FROM room_bookings rb WHERE ${ROOM_COND.pending}`),
        borrowing: c(`SELECT COUNT(*) AS c FROM borrow_requests br WHERE ${BORROW_COND.borrowing}`)
                 + c(`SELECT COUNT(*) AS c FROM room_bookings rb WHERE ${ROOM_COND.borrowing}`)
    };
}

/* ---------- GET /api/handoffs?tab=pending|borrowing|history&type=all|equipment|room&q=&page= ---------- */
router.get('/', (req, res) => {
    try {
        const tab = TABS.includes(req.query.tab) ? req.query.tab : 'pending';
        const type = TYPES.includes(req.query.type) ? req.query.type : 'all';
        const q = clean(req.query.q, 100).toLowerCase();
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const now = today();

        let rows = [];

        if (type !== 'room') {
            const list = db.prepare(`
                SELECT br.id, br.ticket_code, br.status, br.expected_return_date, br.handled_at, br.handed_at, br.returned_at,
                       date(br.returned_at, 'localtime') AS returned_on,
                       u.full_name, u.role, u.class_name,
                       (SELECT COUNT(*) FROM borrow_request_items WHERE request_id = br.id) AS type_count,
                       (SELECT COALESCE(SUM(COALESCE(delivered_qty, quantity)), 0) FROM borrow_request_items WHERE request_id = br.id) AS total_qty,
                       (SELECT e.name FROM borrow_request_items i JOIN equipment e ON e.id = i.equipment_id
                         WHERE i.request_id = br.id ORDER BY e.name LIMIT 1) AS first_name,
                       (SELECT COALESCE(delivered_qty, quantity) FROM borrow_request_items i JOIN equipment e ON e.id = i.equipment_id
                         WHERE i.request_id = br.id ORDER BY e.name LIMIT 1) AS first_qty
                FROM borrow_requests br JOIN users u ON u.id = br.user_id
                WHERE ${BORROW_COND[tab]}
            `).all();
            list.forEach(r => {
                const overdue = (r.status === 'borrowing' || r.status === 'overdue') && r.expected_return_date < now;
                rows.push({
                    type: 'equipment', id: r.id, code: r.ticket_code,
                    full_name: r.full_name, role: r.role, class_name: r.class_name,
                    content: r.type_count > 1 ? `${r.type_count} loại · ${r.total_qty} thiết bị` : `${r.first_name || 'Thiết bị'} × ${r.first_qty ?? 0}`,
                    due_date: r.expected_return_date, due_time: null,
                    returned_on: r.returned_on || null,   // ngày thực nhận lại (tab Lịch sử)
                    late_days: overdue ? Math.round((Date.parse(now) - Date.parse(r.expected_return_date)) / 86400000) : 0,
                    status: r.status === 'returned' ? 'returned' : overdue ? 'overdue' : r.status === 'approved' ? 'waiting' : 'borrowing',
                    overdue,
                    event_at: tab === 'pending' ? r.handled_at : tab === 'borrowing' ? r.handed_at : r.returned_at
                });
            });
        }

        if (type !== 'equipment') {
            const list = db.prepare(`
                SELECT rb.id, rb.status, rb.usage_date, rb.end_time, rb.handled_at, rb.handed_at, rb.returned_at,
                       r.name AS room_name, u.full_name, u.role, u.class_name
                FROM room_bookings rb
                JOIN rooms r ON r.id = rb.room_id
                JOIN users u ON u.id = rb.teacher_id
                WHERE ${ROOM_COND[tab]}
            `).all();
            list.forEach(r => rows.push({
                type: 'room', id: r.id, code: formatCode('PD', r.id),
                full_name: r.full_name, role: r.role, class_name: r.class_name,
                content: `${r.room_name} · 1 chìa khóa`,
                due_date: r.usage_date, due_time: String(r.end_time || '').slice(0, 5),
                status: r.status === 'finished' ? 'finished' : r.handed_at ? 'in_use' : 'waiting',
                overdue: false,
                event_at: tab === 'pending' ? r.handled_at : tab === 'borrowing' ? r.handed_at : r.returned_at
            }));
        }

        if (q) {
            rows = rows.filter(r => [r.code, r.full_name, r.class_name, r.content]
                .some(v => String(v || '').toLowerCase().includes(q)));
        }

        // Chờ bàn giao: hạn sớm nhất trước · Đang mượn: quá hạn trước rồi hạn sớm nhất · Lịch sử: mới nhất trước
        const dueKey = (r) => `${r.due_date || ''} ${r.due_time || ''}`;
        rows.sort((a, b) => {
            if (tab === 'history') return (a.event_at < b.event_at ? 1 : a.event_at > b.event_at ? -1 : b.id - a.id);
            if (tab === 'borrowing' && a.overdue !== b.overdue) return a.overdue ? -1 : 1;
            return dueKey(a) < dueKey(b) ? -1 : dueKey(a) > dueKey(b) ? 1 : a.id - b.id;
        });

        const total = rows.length;
        const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
        const cur = Math.min(page, pages);
        const slice = rows.slice((cur - 1) * PAGE_SIZE, cur * PAGE_SIZE);

        res.status(200).json({
            success: true, data: slice,
            total, page: cur, pages, pageSize: PAGE_SIZE,
            counts: counts()
        });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- GET /api/handoffs/:type/:id — chi tiết ---------- */
router.get('/:type/:id', (req, res) => {
    try {
        const { type } = req.params;
        const id = Number(req.params.id);
        if (!TYPES.includes(type) || !Number.isInteger(id) || id <= 0) return fail(res, 400, 'Yêu cầu không hợp lệ');

        const handler = adminName(req);

        if (type === 'equipment') {
            const r = getBorrow(id);
            if (!r) return fail(res, 404, 'Không tìm thấy phiếu');
            const stage = stageOfBorrow(r);
            if (stage === 'other') return fail(res, 409, 'Phiếu này chưa được duyệt nên chưa thể bàn giao.');
            return res.status(200).json({ success: true, data: {
                type, id, code: r.ticket_code, status: r.status, stage,
                overdue: stage === 'active' && r.expected_return_date < today(),
                full_name: r.full_name, role: r.role, class_name: r.class_name,
                purpose: r.purpose, expected_return_date: r.expected_return_date,
                requested_return_date: r.requested_return_date,
                late_days: stage === 'active' && r.expected_return_date < today() ? Math.round((Date.parse(today()) - Date.parse(r.expected_return_date)) / 86400000) : 0,
                handled_at: r.handled_at, handed_at: r.handed_at, returned_at: r.returned_at,
                handover_note: r.handover_note, return_note: r.return_note,
                handler,
                items: r.items.map(i => ({
                    ...i,
                    outstanding: Math.max(0, (i.delivered_qty ?? 0) - i.returned_qty)
                }))
            }});
        }

        const b = getRoom(id);
        if (!b) return fail(res, 404, 'Không tìm thấy phiếu');
        const stage = stageOfRoom(b);
        if (stage === 'other') return fail(res, 409, 'Phiếu này chưa được duyệt nên chưa thể bàn giao.');
        res.status(200).json({ success: true, data: {
            type, id, code: formatCode('PD', id), status: b.status, stage, overdue: false,
            full_name: b.full_name, role: b.role, class_name: b.user_class,
            purpose: b.purpose, usage_date: b.usage_date, start_time: b.start_time, end_time: b.end_time,
            room_name: b.room_name, lesson_name: b.lesson_name, booking_class: b.class_name,
            handled_at: b.handled_at, handed_at: b.handed_at, returned_at: b.returned_at,
            handover_note: b.handover_note, return_note: b.return_note,
            handover_keys: b.handover_keys, handover_condition: b.handover_condition,
            return_keys: b.return_keys, return_condition: b.return_condition,
            handler, items: []
        }});
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* Đọc & kiểm tra danh sách dòng thiết bị gửi lên */
function readItems(body, r, { mode }) {
    const reserved = !!r.stock_reserved;
    const sent = Array.isArray(body.items) ? body.items : [];
    const out = [];
    for (const it of r.items) {
        const row = sent.find(x => Number(x.equipment_id) === it.equipment_id);
        if (!row) return { error: `Thiếu thông tin thiết bị: ${it.name}.` };
        const qty = Number(row.qty);
        if (!Number.isInteger(qty) || qty < 0) return { error: `Số lượng không hợp lệ: ${it.name}.` };

        if (mode === 'handover') {
            if (qty > 0 && ['maintenance', 'inactive', 'retired', 'broken'].includes(it.equipment_status)) {
                return { error: `Thiết bị đã ngừng cho mượn: ${it.name}.`, status: 409 };
            }
            if (qty > it.requested) return { error: `${it.name}: số lượng giao không được vượt quá ${it.requested}.` };
            // Phiếu đã giữ chỗ từ lúc duyệt thì kho đã trừ rồi, không kiểm tra lại với số khả dụng hiện tại
            if (!reserved && qty > it.available) return { error: `Không đủ số lượng khả dụng: ${it.name}.`, status: 409 };
            const cond = DELIVER_CONDITIONS.includes(row.condition) ? row.condition : null;
            if (!cond) return { error: `Chọn tình trạng thiết bị: ${it.name}.` };
            out.push({ ...it, qty, condition: cond });
        } else {
            const outstanding = Math.max(0, (it.delivered_qty ?? 0) - it.returned_qty);
            if (qty > outstanding) return { error: `${it.name}: số lượng trả không được vượt quá ${outstanding}.` };
            const cond = RETURN_CONDITIONS.includes(row.condition) ? row.condition : null;
            if (!cond) return { error: `Chọn tình trạng thiết bị: ${it.name}.` };
            out.push({ ...it, qty, condition: cond, outstanding });
        }
    }
    return { items: out };
}

/* ---------- PUT /api/handoffs/:type/:id/handover  { confirmed, note, items:[{equipment_id, qty, condition}] } ---------- */
router.put('/:type/:id/handover', (req, res) => {
    try {
        const { type } = req.params;
        const id = Number(req.params.id);
        if (!TYPES.includes(type) || !Number.isInteger(id) || id <= 0) return fail(res, 400, 'Yêu cầu không hợp lệ');
        if (req.body.confirmed !== true) return fail(res, 400, 'Vui lòng xác nhận người mượn đã nhận và ký xác nhận.');

        const note = clean(req.body.note, 500);
        const adminId = req.session.user.id;

        if (type === 'equipment') {
            const r = getBorrow(id);
            if (!r) return fail(res, 404, 'Không tìm thấy phiếu');
            if (r.status !== 'approved') return fail(res, 409, 'Phiếu không ở trạng thái chờ bàn giao.');

            const parsed = readItems(req.body, r, { mode: 'handover' });
            if (parsed.error) return fail(res, parsed.status || 400, parsed.error);
            if (!parsed.items.some(i => i.qty > 0)) return fail(res, 400, 'Cần giao ít nhất 1 thiết bị.');

            // Ngày nhận lại: mặc định giữ ngày người mượn đã đề nghị; admin có thể chỉnh lại khi giao đồ
            let returnDate = r.expected_return_date;
            if (req.body.return_date !== undefined && req.body.return_date !== null && req.body.return_date !== '') {
                const d = clean(req.body.return_date, 10);
                if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) !== d) {
                    return fail(res, 400, 'Ngày nhận lại không hợp lệ.');
                }
                if (d < today()) return fail(res, 400, 'Ngày nhận lại không được trước ngày bàn giao.');
                returnDate = d;
            }
            const changedDate = returnDate !== r.expected_return_date;

            const result = db.transaction(() => {
                const upd = db.prepare(`
                    UPDATE borrow_requests
                    SET status = 'borrowing', stock_reserved = 0, handed_at = CURRENT_TIMESTAMP, handed_by = ?, handover_note = ?,
                        expected_return_date = ?,
                        requested_return_date = CASE WHEN ? THEN COALESCE(requested_return_date, expected_return_date) ELSE requested_return_date END
                    WHERE id = ? AND status = 'approved'
                `).run(adminId, note || null, returnDate, changedDate ? 1 : 0, id);
                if (upd.changes === 0) return 'conflict';

                for (const i of parsed.items) {
                    if (r.stock_reserved) {
                        // Kho đã trừ đủ số lượng yêu cầu lúc duyệt: giao thiếu thì hoàn phần chưa giao về kho
                        if (i.requested > i.qty) {
                            db.prepare('UPDATE equipment SET available_quantity = available_quantity + ? WHERE id = ?')
                                .run(i.requested - i.qty, i.equipment_id);
                        }
                    } else {
                        // Phiếu duyệt từ trước khi có giữ chỗ: trừ tồn khi giao; điều kiện >= chặn hai thao tác cùng lúc
                        const dec = db.prepare(`
                            UPDATE equipment SET available_quantity = available_quantity - ?
                            WHERE id = ? AND available_quantity >= ?
                        `).run(i.qty, i.equipment_id, i.qty);
                        if (dec.changes === 0) throw new Error(`Không đủ số lượng khả dụng: ${i.name}.`);
                    }
                    db.prepare(`
                        UPDATE borrow_request_items
                        SET delivered_qty = ?, delivered_condition = ?, returned_qty = 0
                        WHERE request_id = ? AND equipment_id = ?
                    `).run(i.qty, i.condition, id, i.equipment_id);
                }
                return 'ok';
            })();
            if (result === 'conflict') return fail(res, 409, 'Phiếu đã được xử lý.');

            safe(() => notifyUser(r.user_id, {
                title: 'Đã bàn giao thiết bị',
                content: `${r.ticket_code} · Ngày nhận lại ${returnDate.split('-').reverse().join('/')}`,
                category: 'Bàn giao',
                link: null
            }));
            return res.status(200).json({ success: true, status: 'borrowing' });
        }

        const b = getRoom(id);
        if (!b) return fail(res, 404, 'Không tìm thấy phiếu');
        if (stageOfRoom(b) !== 'waiting') return fail(res, 409, 'Phiếu không ở trạng thái chờ bàn giao.');
        if (b.room_status !== 'active') return fail(res, 409, 'Phòng đã ngừng hoạt động.');

        const keys = Number(req.body.keys);
        if (!Number.isInteger(keys) || keys < 1 || keys > MAX_KEYS) return fail(res, 400, `Số chìa khóa bàn giao phải từ 1 đến ${MAX_KEYS}.`);
        const condition = String(req.body.condition || '');
        if (!ROOM_HANDOVER_CONDITIONS.includes(condition)) return fail(res, 400, 'Chọn tình trạng phòng.');

        const upd = db.prepare(`
            UPDATE room_bookings
            SET handed_at = CURRENT_TIMESTAMP, handed_by = ?, handover_note = ?,
                handover_keys = ?, handover_condition = ?
            WHERE id = ? AND status = 'approved' AND handed_at IS NULL
        `).run(adminId, note || null, keys, condition, id);
        if (upd.changes === 0) return fail(res, 409, 'Phiếu đã được xử lý.');

        safe(() => notifyUser(b.teacher_id, {
            title: 'Đã bàn giao chìa khóa phòng',
            content: `${formatCode('PD', id)} · ${b.room_name} · ${b.usage_date} ${String(b.start_time).slice(0, 5)}–${String(b.end_time).slice(0, 5)}`,
            category: 'Bàn giao',
            link: '/teacher/schedule'
        }));
        res.status(200).json({ success: true, status: 'in_use' });
    } catch (error) {
        const known = /Không đủ số lượng/.test(error.message);
        res.status(known ? 409 : 500).json({ success: false, message: error.message });
    }
});

/* ---------- PUT /api/handoffs/:type/:id/return
   { confirmed, note, mode: 'full' | 'issue', items:[{equipment_id, qty, condition}] }
   full  = nhận đủ, thiết bị bình thường → hoàn tất phiếu
   issue = có thiếu / hỏng → ghi nhận phần thực trả, mở sự cố; phiếu chỉ đóng khi đã nhận lại đủ số lượng ---------- */
router.put('/:type/:id/return', (req, res) => {
    try {
        const { type } = req.params;
        const id = Number(req.params.id);
        if (!TYPES.includes(type) || !Number.isInteger(id) || id <= 0) return fail(res, 400, 'Yêu cầu không hợp lệ');
        if (req.body.confirmed !== true) return fail(res, 400, 'Vui lòng xác nhận người trả đã ký xác nhận.');

        const mode = req.body.mode === 'issue' ? 'issue' : 'full';
        const note = clean(req.body.note, 500);
        const adminId = req.session.user.id;

        if (type === 'room') {
            const b = getRoom(id);
            if (!b) return fail(res, 404, 'Không tìm thấy phiếu');
            if (stageOfRoom(b) !== 'active') return fail(res, 409, 'Phòng chưa được bàn giao hoặc đã nhận trả.');
            const keys = Number(req.body.keys);
            const given = b.handover_keys || 1;
            if (!Number.isInteger(keys) || keys < 0 || keys > given) return fail(res, 400, `Số chìa khóa nhận lại phải từ 0 đến ${given}.`);
            const condition = String(req.body.condition || '');
            if (!ROOM_RETURN_CONDITIONS.includes(condition)) return fail(res, 400, 'Chọn tình trạng phòng.');

            const result = db.transaction(() => {
                const upd = db.prepare(`
                    UPDATE room_bookings
                    SET status = 'finished', returned_at = CURRENT_TIMESTAMP, returned_by = ?, return_note = ?,
                        return_keys = ?, return_condition = ?
                    WHERE id = ? AND status = 'approved' AND handed_at IS NOT NULL
                `).run(adminId, note || null, keys, condition, id);
                if (upd.changes === 0) return null;
                // Thiếu chìa khóa: vẫn đóng phiếu nhưng mở sự cố để theo dõi
                if (keys < given) {
                    db.prepare(`
                        INSERT INTO room_incidents (booking_id, room_id, category, description, action, created_by)
                        VALUES (?, ?, 'Thiếu chìa khóa', ?, ?, ?)
                    `).run(id, b.room_id, `Nhận lại ${keys}/${given} chìa khóa phòng ${b.room_name}.`, 'Liên hệ giáo viên để thu hồi chìa khóa.', adminId);
                    return { missingKeys: given - keys };
                }
                return {};
            })();
            if (!result) return fail(res, 409, 'Phiếu đã được xử lý.');
            if (result.missingKeys) {
                safe(() => notifyAdmins({
                    title: 'Có sự cố phòng khi nhận trả',
                    content: `${formatCode('PD', id)} · ${b.room_name} · thiếu ${result.missingKeys} chìa khóa`,
                    category: 'Sự cố',
                    link: '/admin/issues'
                }));
            }

            safe(() => notifyUser(b.teacher_id, {
                title: 'Đã nhận trả phòng',
                content: `${formatCode('PD', id)} · ${b.room_name}`,
                category: 'Nhận trả',
                link: '/teacher/schedule'
            }));
            return res.status(200).json({ success: true, status: 'finished' });
        }

        const r = getBorrow(id);
        if (!r) return fail(res, 404, 'Không tìm thấy phiếu');
        if (stageOfBorrow(r) !== 'active') return fail(res, 409, 'Phiếu không ở trạng thái đang mượn.');

        const parsed = readItems(req.body, r, { mode: 'return' });
        if (parsed.error) return fail(res, parsed.status || 400, parsed.error);
        const items = parsed.items;

        const hasIssue = items.some(i => i.qty < i.outstanding || (i.qty > 0 && i.condition === 'damaged'));
        if (mode === 'full' && hasIssue) {
            return fail(res, 409, 'Còn thiết bị thiếu hoặc hỏng. Dùng "Ghi nhận thiếu / hỏng" để mở sự cố.');
        }
        if (mode === 'issue' && !hasIssue) {
            return fail(res, 409, 'Không có thiết bị thiếu hoặc hỏng. Dùng "Xác nhận nhận trả" để hoàn tất.');
        }
        if (!items.some(i => i.outstanding > 0)) return fail(res, 409, 'Phiếu không còn thiết bị cần nhận trả.');

        const summary = [];
        const result = db.transaction(() => {
            const open = db.prepare(`
                SELECT 1 FROM borrow_requests WHERE id = ? AND status IN ('borrowing', 'overdue')
            `).get(id);
            if (!open) return { conflict: true };

            let remaining = 0;
            for (const i of items) {
                const missing = i.outstanding - i.qty;
                remaining += missing;

                db.prepare(`
                    UPDATE borrow_request_items
                    SET returned_qty = COALESCE(returned_qty, 0) + ?, returned_condition = ?
                    WHERE request_id = ? AND equipment_id = ?
                `).run(i.qty, i.condition, id, i.equipment_id);

                // Chỉ thiết bị hoạt động bình thường mới trở lại kho khả dụng
                if (i.qty > 0 && i.condition === 'ok') {
                    db.prepare('UPDATE equipment SET available_quantity = available_quantity + ? WHERE id = ?')
                        .run(i.qty, i.equipment_id);
                }

                if (i.qty > 0 && i.condition === 'damaged') {
                    db.prepare(`
                        INSERT INTO equipment_incidents (borrow_id, equipment_id, kind, quantity, note, created_by)
                        VALUES (?, ?, 'damaged', ?, ?, ?)
                    `).run(id, i.equipment_id, i.qty, note || null, adminId);
                    summary.push(`${i.name}: ${i.qty} hỏng`);
                }

                // Thiếu: mỗi (phiếu, thiết bị) chỉ có 1 sự cố "thiếu" còn mở, số lượng = số còn thiếu hiện tại
                const openMissing = db.prepare(`
                    SELECT id FROM equipment_incidents
                    WHERE borrow_id = ? AND equipment_id = ? AND kind = 'missing' AND status <> 'resolved'
                `).get(id, i.equipment_id);
                if (missing > 0) {
                    if (openMissing) {
                        db.prepare('UPDATE equipment_incidents SET quantity = ?, note = COALESCE(?, note) WHERE id = ?')
                            .run(missing, note || null, openMissing.id);
                    } else {
                        db.prepare(`
                            INSERT INTO equipment_incidents (borrow_id, equipment_id, kind, quantity, note, created_by)
                            VALUES (?, ?, 'missing', ?, ?, ?)
                        `).run(id, i.equipment_id, missing, note || null, adminId);
                    }
                    summary.push(`${i.name}: thiếu ${missing}`);
                } else if (openMissing) {
                    db.prepare("UPDATE equipment_incidents SET status = 'resolved' WHERE id = ?").run(openMissing.id);
                }
            }

            if (remaining === 0) {
                db.prepare(`
                    UPDATE borrow_requests
                    SET status = 'returned', returned_at = CURRENT_TIMESTAMP, returned_by = ?, return_note = ?
                    WHERE id = ?
                `).run(adminId, note || null, id);
            } else {
                db.prepare('UPDATE borrow_requests SET return_note = COALESCE(?, return_note) WHERE id = ?')
                    .run(note || null, id);
            }
            return { remaining };
        })();
        if (result.conflict) return fail(res, 409, 'Phiếu đã được xử lý.');

        const closed = result.remaining === 0;
        safe(() => notifyUser(r.user_id, {
            title: closed ? 'Đã nhận trả thiết bị' : 'Đã ghi nhận trả một phần thiết bị',
            content: `${r.ticket_code}${summary.length ? ' · ' + summary.join('; ') : ''}`,
            category: 'Nhận trả',
            link: null
        }));
        if (summary.length) {
            safe(() => notifyAdmins({
                title: 'Có sự cố thiết bị khi nhận trả',
                content: `${r.ticket_code} · ${summary.join('; ')}`,
                category: 'Sự cố',
                link: '/admin/issues'
            }));
        }
        res.status(200).json({ success: true, status: closed ? 'returned' : 'borrowing', remaining: result.remaining });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

/* ---------- POST /api/handoffs/room/:id/incident — báo sự cố phòng khi bàn giao / nhận trả
   { category, description, action } — không đổi trạng thái phiếu, chỉ mở sự cố ---------- */
router.post('/room/:id/incident', (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) return fail(res, 400, 'Yêu cầu không hợp lệ');
        const b = getRoom(id);
        if (!b) return fail(res, 404, 'Không tìm thấy phiếu');
        const stage = stageOfRoom(b);
        if (stage !== 'waiting' && stage !== 'active') return fail(res, 409, 'Phiếu này không còn ở bước bàn giao hoặc nhận trả.');

        const category = clean(req.body.category, 100);
        const description = clean(req.body.description, 1000);
        const action = clean(req.body.action, 1000);
        if (!category) return fail(res, 400, 'Chọn hạng mục gặp sự cố.');
        if (!description) return fail(res, 400, 'Nhập mô tả tình trạng.');

        const r = db.prepare(`
            INSERT INTO room_incidents (booking_id, room_id, category, description, action, created_by)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(id, b.room_id, category, description, action || null, req.session.user.id);

        safe(() => notifyAdmins({
            title: 'Có sự cố phòng',
            content: `${formatCode('PD', id)} · ${b.room_name} · ${category}`,
            category: 'Sự cố',
            link: '/admin/issues'
        }));
        res.status(201).json({ success: true, id: r.lastInsertRowid });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

module.exports = router;
