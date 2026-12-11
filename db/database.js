const Database = require('better-sqlite3');
const path = require('path');
const bcrypt = require('bcrypt');

const db = new Database(process.env.STEM_DB_PATH || path.join(__dirname, 'stem_lab.db'));
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    role TEXT CHECK( role IN ('student', 'teacher', 'admin') ) NOT NULL,
    full_name TEXT NOT NULL,
    class_name TEXT,
    email TEXT UNIQUE,
    avatar_url TEXT,
    bio TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS rooms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    capacity INTEGER,
    status TEXT DEFAULT 'active'
  );

  CREATE TABLE IF NOT EXISTS room_bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL,
    teacher_id INTEGER NOT NULL,
    usage_date DATE NOT NULL,
    start_time TIME NOT NULL,
    end_time TIME NOT NULL,
    is_class_schedule INTEGER DEFAULT 1,
    class_name TEXT,
    lesson_name TEXT,
    purpose TEXT NOT NULL,
    status TEXT CHECK( status IN ('pending', 'approved', 'rejected', 'finished') ) DEFAULT 'pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (room_id) REFERENCES rooms(id),
    FOREIGN KEY (teacher_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS equipment (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    category TEXT,
    total_quantity INTEGER NOT NULL,
    available_quantity INTEGER NOT NULL,
    status TEXT DEFAULT 'available'
  );

  CREATE TABLE IF NOT EXISTS borrow_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_code TEXT UNIQUE NOT NULL,
    user_id INTEGER NOT NULL,
    expected_return_date DATE NOT NULL,
    purpose TEXT,
    status TEXT CHECK( status IN ('pending', 'approved', 'rejected', 'borrowing', 'returned', 'overdue', 'cancelled') ) DEFAULT 'pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS borrow_request_items (
    request_id INTEGER NOT NULL,
    equipment_id INTEGER NOT NULL,
    quantity INTEGER NOT NULL,
    PRIMARY KEY (request_id, equipment_id),
    FOREIGN KEY (request_id) REFERENCES borrow_requests(id) ON DELETE CASCADE,
    FOREIGN KEY (equipment_id) REFERENCES equipment(id)
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    category TEXT NOT NULL,
    is_read INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );
`);

const checkAdmin = db.prepare("SELECT * FROM users WHERE username = ?").get('admin');
if (!checkAdmin) {
    const hash = bcrypt.hashSync('admin123', 10);
    db.prepare(`INSERT INTO users (username, password, role, full_name) VALUES (?, ?, ?, ?)`).run('admin', hash, 'admin', 'Quản trị viên');
}

// --- Migration: thêm cột link cho thông báo + index (chạy an toàn nhiều lần) ---
const notiCols = db.prepare("PRAGMA table_info(notifications)").all().map(c => c.name);
if (!notiCols.includes('link')) {
    db.exec("ALTER TABLE notifications ADD COLUMN link TEXT");
}
db.exec("CREATE INDEX IF NOT EXISTS idx_noti_user ON notifications(user_id, is_read, created_at)");

const userCols = db.prepare("PRAGMA table_info(users)").all().map(c => c.name);
if (!userCols.includes('phone')) {
    db.exec("ALTER TABLE users ADD COLUMN phone TEXT");
}

// --- Migration: cột phục vụ trang Yêu cầu (duyệt / từ chối) ---
const addCol = (table, col, type) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
    if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
};
addCol('borrow_requests', 'stock_reserved', 'INTEGER NOT NULL DEFAULT 0'); // 1 = kho đã bị trừ (giữ chỗ) từ lúc duyệt; phiếu duyệt trước đây = 0
addCol('borrow_requests', 'borrow_date', 'DATE');        // ngày bắt đầu mượn
addCol('borrow_requests', 'note', 'TEXT');               // ghi chú từ người mượn
addCol('borrow_requests', 'admin_note', 'TEXT');         // ghi chú admin khi duyệt
addCol('borrow_requests', 'reject_reason', 'TEXT');      // lý do từ chối
addCol('borrow_requests', 'handled_at', 'DATETIME');
addCol('borrow_requests', 'handled_by', 'INTEGER');
addCol('room_bookings', 'subject_group', 'TEXT');          // tổ / nhóm chuyên môn đặt phòng dạy nhóm (Ngữ văn, Ngoại ngữ…)
addCol('room_bookings', 'attendees', 'INTEGER');           // số học sinh dự kiến tham gia
addCol('room_bookings', 'attachment_name', 'TEXT');      // tên tài liệu đính kèm
addCol('room_bookings', 'admin_note', 'TEXT');
addCol('room_bookings', 'reject_reason', 'TEXT');
addCol('room_bookings', 'handled_at', 'DATETIME');
addCol('room_bookings', 'handled_by', 'INTEGER');

// --- Migration: cho phép trạng thái 'rejected' ở phiếu mượn (SQLite phải dựng lại bảng để sửa CHECK) ---
const borrowSql = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='borrow_requests'").get().sql;
if (!borrowSql.includes("'rejected'")) {
    db.pragma('foreign_keys = OFF');
    db.transaction(() => {
        db.exec(`
            CREATE TABLE borrow_requests_new (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ticket_code TEXT UNIQUE NOT NULL,
                user_id INTEGER NOT NULL,
                expected_return_date DATE NOT NULL,
                purpose TEXT,
                status TEXT CHECK( status IN ('pending', 'approved', 'rejected', 'borrowing', 'returned', 'overdue', 'cancelled') ) DEFAULT 'pending',
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
                borrow_date DATE,
                note TEXT,
                admin_note TEXT,
                reject_reason TEXT,
                handled_at DATETIME,
                handled_by INTEGER,
                FOREIGN KEY (user_id) REFERENCES users(id)
            );
            INSERT INTO borrow_requests_new
                (id, ticket_code, user_id, expected_return_date, purpose, status, created_at,
                 borrow_date, note, admin_note, reject_reason, handled_at, handled_by)
            SELECT id, ticket_code, user_id, expected_return_date, purpose, status, created_at,
                   borrow_date, note, admin_note, reject_reason, handled_at, handled_by
            FROM borrow_requests;
            DROP TABLE borrow_requests;
            ALTER TABLE borrow_requests_new RENAME TO borrow_requests;
        `);
    })();
    db.pragma('foreign_keys = ON');
}

// --- Migration: bàn giao & nhận trả (chạy SAU bước dựng lại bảng borrow_requests ở trên) ---
addCol('borrow_requests', 'handed_at', 'DATETIME');      // lúc bàn giao thiết bị
addCol('borrow_requests', 'handed_by', 'INTEGER');
addCol('borrow_requests', 'handover_note', 'TEXT');
addCol('borrow_requests', 'returned_at', 'DATETIME');    // lúc nhận trả đủ
addCol('borrow_requests', 'returned_by', 'INTEGER');
addCol('borrow_requests', 'cancel_reason', 'TEXT');      // học sinh tự hủy phiếu chưa bàn giao
addCol('borrow_requests', 'cancelled_at', 'DATETIME');
addCol('borrow_requests', 'return_note', 'TEXT');
addCol('borrow_request_items', 'delivered_qty', 'INTEGER');            // số lượng thực giao
addCol('borrow_request_items', 'delivered_condition', 'TEXT');         // ok | worn
addCol('borrow_request_items', 'returned_qty', 'INTEGER DEFAULT 0');   // số lượng đã nhận lại (cộng dồn)
addCol('borrow_request_items', 'returned_condition', 'TEXT');          // ok | damaged (lần nhận gần nhất)
// Phòng: 'approved' + handed_at = đang sử dụng · 'finished' = đã nhận trả phòng
addCol('room_bookings', 'handed_at', 'DATETIME');
addCol('room_bookings', 'handed_by', 'INTEGER');
addCol('room_bookings', 'handover_note', 'TEXT');
addCol('room_bookings', 'returned_at', 'DATETIME');
addCol('room_bookings', 'returned_by', 'INTEGER');
addCol('room_bookings', 'return_note', 'TEXT');
addCol('room_bookings', 'handover_keys', 'INTEGER');      // số chìa khóa đã giao
addCol('room_bookings', 'handover_condition', 'TEXT');    // tình trạng phòng lúc giao
addCol('room_bookings', 'return_keys', 'INTEGER');        // số chìa khóa nhận lại
addCol('room_bookings', 'return_condition', 'TEXT');      // tình trạng phòng lúc nhận trả

// Sự cố phòng ghi nhận khi bàn giao / nhận trả (trang "Sự cố & bảo dưỡng" sẽ dùng bảng này)
db.exec(`
  CREATE TABLE IF NOT EXISTS room_incidents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_id INTEGER NOT NULL,
    room_id INTEGER NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    action TEXT,
    status TEXT CHECK( status IN ('new', 'processing', 'resolved') ) DEFAULT 'new',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    created_by INTEGER,
    FOREIGN KEY (booking_id) REFERENCES room_bookings(id),
    FOREIGN KEY (room_id) REFERENCES rooms(id)
  );
`);

// Sự cố thiết bị mở khi nhận trả thiếu / hỏng (trang "Sự cố & bảo dưỡng" sẽ dùng bảng này)
db.exec(`
  CREATE TABLE IF NOT EXISTS equipment_incidents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    borrow_id INTEGER NOT NULL,
    equipment_id INTEGER NOT NULL,
    kind TEXT CHECK( kind IN ('missing', 'damaged') ) NOT NULL,
    quantity INTEGER NOT NULL,
    note TEXT,
    status TEXT CHECK( status IN ('new', 'processing', 'resolved') ) DEFAULT 'new',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    created_by INTEGER,
    FOREIGN KEY (borrow_id) REFERENCES borrow_requests(id),
    FOREIGN KEY (equipment_id) REFERENCES equipment(id)
  );
`);

// --- Migration: Kho thiết bị (vị trí, mô tả, thông số, ảnh, người phụ trách) + sổ nhập kho ---
addCol('equipment_incidents', 'attachment_name', 'TEXT');   // tệp học sinh đính kèm khi báo sự cố
addCol('equipment_incidents', 'attachment_data', 'BLOB');
addCol('equipment', 'location', 'TEXT');        // vị trí lưu trữ, vd. "Tủ A1 · Ngăn 02"
addCol('equipment', 'description', 'TEXT');     // mô tả ngắn
addCol('equipment', 'specs', 'TEXT');           // thông số kỹ thuật
addCol('equipment', 'image', 'TEXT');           // đường dẫn ảnh, vd. /uploads/equipment/ab12.jpg
addCol('equipment', 'managed_by', 'INTEGER');   // admin phụ trách (người tạo)
db.exec(`
  CREATE TABLE IF NOT EXISTS equipment_stock_in (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    equipment_id INTEGER NOT NULL,
    quantity INTEGER NOT NULL,
    received_date DATE NOT NULL,
    source TEXT,
    created_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (equipment_id) REFERENCES equipment(id)
  );
`);

// --- Migration: trang Sự cố & bảo dưỡng (tiêu đề, kết quả xử lý, lịch kiểm tra tiếp theo, bảo dưỡng định kỳ) ---
addCol('equipment_incidents', 'title', 'TEXT');
addCol('equipment_incidents', 'result', 'TEXT');
addCol('equipment_incidents', 'next_check', 'DATE');
addCol('equipment_incidents', 'resolved_at', 'DATETIME');
addCol('room_incidents', 'result', 'TEXT');
addCol('room_incidents', 'next_check', 'DATE');
addCol('room_incidents', 'resolved_at', 'DATETIME');
db.exec(`
  CREATE TABLE IF NOT EXISTS equipment_maintenance (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    location TEXT,
    equipment_count INTEGER DEFAULT 0,
    due_date DATE NOT NULL,
    status TEXT CHECK( status IN ('new', 'processing', 'resolved') ) DEFAULT 'new',
    result TEXT,
    next_check DATE,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    created_by INTEGER,
    resolved_at DATETIME
  );
`);

// --- Diễn đàn + kiểm duyệt: bài viết, bình luận, thích, lưu, báo cáo ---
db.exec(`
  CREATE TABLE IF NOT EXISTS forum_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    topic TEXT,
    status TEXT CHECK( status IN ('visible', 'hidden', 'deleted') ) DEFAULT 'visible',
    mod_reason TEXT,
    moderated_by INTEGER,
    moderated_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (author_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS forum_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    author_id INTEGER NOT NULL,
    body TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (post_id) REFERENCES forum_posts(id),
    FOREIGN KEY (author_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS forum_likes (
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    PRIMARY KEY (post_id, user_id),
    FOREIGN KEY (post_id) REFERENCES forum_posts(id)
  );

  CREATE TABLE IF NOT EXISTS forum_saves (
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    PRIMARY KEY (post_id, user_id),
    FOREIGN KEY (post_id) REFERENCES forum_posts(id)
  );

  CREATE TABLE IF NOT EXISTS forum_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    reporter_id INTEGER NOT NULL,
    reason TEXT NOT NULL,
    detail TEXT,
    status TEXT CHECK( status IN ('open', 'dismissed', 'actioned') ) DEFAULT 'open',
    handled_by INTEGER,
    handled_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (post_id) REFERENCES forum_posts(id),
    FOREIGN KEY (reporter_id) REFERENCES users(id)
  );
`);
addCol('forum_posts', 'attachment_name', 'TEXT');           // tệp đính kèm bài viết
addCol('forum_posts', 'attachment_data', 'BLOB');
addCol('forum_posts', 'link_url', 'TEXT');                  // liên kết đính kèm bài viết (http/https)
addCol('forum_posts', 'pinned_at', 'DATETIME');             // thời điểm quản trị viên ghim bài (NULL = không ghim)
db.exec("CREATE INDEX IF NOT EXISTS idx_forum_reports_post ON forum_reports(post_id, status)");
db.exec("CREATE INDEX IF NOT EXISTS idx_forum_posts_status ON forum_posts(status, created_at)");

// --- Báo cáo vận hành (kiểm kê / bảo dưỡng / nhập kho): lưu ảnh chụp số liệu tại thời điểm lập báo cáo ---
db.exec(`
  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT CHECK( type IN ('inventory', 'maintenance', 'stock_in') ) NOT NULL,
    name TEXT NOT NULL,
    period_from DATE NOT NULL,
    period_to DATE NOT NULL,
    scope TEXT DEFAULT 'all',
    status TEXT CHECK( status IN ('draft', 'completed') ) DEFAULT 'draft',
    comment TEXT,
    proposal TEXT,
    data TEXT,
    created_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME,
    completed_at DATETIME,
    FOREIGN KEY (created_by) REFERENCES users(id)
  );
`);
db.exec("CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, created_at)");

// Dữ liệu giảng dạy dùng cùng phòng, tài khoản và luồng kiểm duyệt hiện có.
db.exec(`
  CREATE TABLE IF NOT EXISTS lesson_reviews (
    booking_id INTEGER PRIMARY KEY REFERENCES room_bookings(id),
    attendance TEXT,
    content TEXT NOT NULL DEFAULT '',
    comment TEXT NOT NULL DEFAULT '',
    status TEXT CHECK(status IN ('draft', 'completed')) DEFAULT 'draft',
    incident_id INTEGER REFERENCES room_incidents(id),
    incident_text TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS materials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id INTEGER NOT NULL REFERENCES users(id),
    booking_id INTEGER REFERENCES room_bookings(id),
    title TEXT NOT NULL,
    description TEXT,
    filename TEXT NOT NULL,
    format TEXT NOT NULL,
    content BLOB NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS material_saves (
    material_id INTEGER NOT NULL REFERENCES materials(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    PRIMARY KEY (material_id, user_id)
  );
`);

addCol('lesson_reviews', 'incident_text', 'TEXT');
db.exec(`CREATE TABLE IF NOT EXISTS notification_preferences (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    requests INTEGER NOT NULL DEFAULT 1,
    schedule INTEGER NOT NULL DEFAULT 1,
    reminders INTEGER NOT NULL DEFAULT 1
)`);
addCol('notification_preferences', 'email', 'INTEGER NOT NULL DEFAULT 1'); // 1 = nhận thêm thông báo qua email

// =====================================================================================
//  ĐỒNG BỘ VỚI THIẾT KẾ FIGMA "STEM Lab" (v2) — mọi bước đều an toàn khi chạy lại nhiều lần
// =====================================================================================

// Dựng lại bảng để sửa CHECK / NOT NULL (SQLite không ALTER được). Chỉ chép các cột trùng tên.
function rebuildTable(name, createSql) {
    const oldCols = db.prepare(`PRAGMA table_info(${name})`).all().map(c => c.name);
    db.pragma('foreign_keys = OFF');
    try {
        db.transaction(() => {
            db.exec(createSql.replace('__T__', `${name}_new`));
            const newCols = db.prepare(`PRAGMA table_info(${name}_new)`).all().map(c => c.name);
            const common = oldCols.filter(c => newCols.includes(c)).join(', ');
            db.exec(`INSERT INTO ${name}_new (${common}) SELECT ${common} FROM ${name};
                     DROP TABLE ${name};
                     ALTER TABLE ${name}_new RENAME TO ${name};`);
        })();
    } finally {
        db.pragma('foreign_keys = ON');
    }
}

// --- 1. Tài khoản: Mã HS/GV, khóa tài khoản, bắt buộc đổi mật khẩu lần đầu, phiên đăng nhập ---
addCol('users', 'code', 'TEXT');                                   // Mã HS/GV (vd. HS10231, GV00018)
addCol('users', 'status', "TEXT NOT NULL DEFAULT 'active' CHECK( status IN ('active', 'locked') )");
addCol('users', 'must_change_password', 'INTEGER NOT NULL DEFAULT 0'); // 1 = phải đổi mật khẩu ở lần đăng nhập đầu
addCol('users', 'password_changed_at', 'DATETIME');
addCol('users', 'last_login_at', 'DATETIME');
addCol('users', 'created_by', 'INTEGER');                          // admin tạo tài khoản
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS idx_users_code ON users(code)");
db.exec("CREATE INDEX IF NOT EXISTS idx_users_role_class ON users(role, class_name)");

db.exec(`
  CREATE TABLE IF NOT EXISTS user_sessions (        -- "Phiên đăng nhập": thiết bị hiện tại / đang hoạt động
    id TEXT PRIMARY KEY,                             -- hash của session token
    user_id INTEGER NOT NULL,
    device TEXT,
    ip TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_seen_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    revoked_at DATETIME,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user ON user_sessions(user_id, revoked_at);
`);

// --- 2. Nhập tài khoản từ bảng tính (NH-0014): lô nhập + từng dòng theo đúng số dòng trong tệp ---
db.exec(`
  CREATE TABLE IF NOT EXISTS account_imports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,            -- hiển thị NH-0014
    file_name TEXT NOT NULL,
    sheet_name TEXT,
    header_row INTEGER DEFAULT 1,
    username_column TEXT,                            -- cột lấy tên đăng nhập; trống -> mã HS/GV viết thường
    status TEXT CHECK( status IN ('validating', 'ready', 'creating', 'completed', 'completed_with_errors', 'cancelled') ) DEFAULT 'validating',
    error_policy TEXT CHECK( error_policy IN ('skip_invalid') ) DEFAULT 'skip_invalid',
    total_rows INTEGER DEFAULT 0,
    created_count INTEGER DEFAULT 0,
    skipped_count INTEGER DEFAULT 0,
    created_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    completed_at DATETIME,
    FOREIGN KEY (created_by) REFERENCES users(id)
  );
  CREATE TABLE IF NOT EXISTS account_import_rows (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    import_id INTEGER NOT NULL,
    row_number INTEGER NOT NULL,                     -- số dòng trong tệp gốc
    code TEXT, full_name TEXT, role TEXT, class_name TEXT, email TEXT, username TEXT,
    status TEXT CHECK( status IN ('valid', 'invalid', 'exists', 'created', 'failed', 'skipped') ) NOT NULL DEFAULT 'valid',
    message TEXT,                                    -- kết quả kiểm tra / lý do lỗi
    user_id INTEGER,                                 -- tài khoản đã tạo
    temp_password TEXT,                              -- chỉ để xuất danh sách cấp tài khoản; XÓA sau khi tải/hết hạn
    attempts INTEGER DEFAULT 0,                      -- số lần thử lại dòng lỗi
    FOREIGN KEY (import_id) REFERENCES account_imports(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id),
    UNIQUE (import_id, row_number)
  );
  CREATE INDEX IF NOT EXISTS idx_import_rows_status ON account_import_rows(import_id, status);
`);

// --- 3. Thiết bị & kho ---
addCol('equipment', 'maintenance_quantity', 'INTEGER NOT NULL DEFAULT 0'); // đang hỏng / bảo dưỡng (kiểm kê = khả dụng + đang mượn + bảo dưỡng)
addCol('equipment', 'usage_notes', 'TEXT');                                // "Lưu ý khi sử dụng"
addCol('equipment', 'updated_at', 'DATETIME');
db.exec("CREATE INDEX IF NOT EXISTS idx_equipment_category ON equipment(category)");
addCol('equipment_stock_in', 'note', 'TEXT');

// --- 4. Phiếu mượn: tên ngắn của phiếu ("Xe tự hành") + người trả/nhận đã ký xác nhận ---
addCol('borrow_requests', 'title', 'TEXT');
addCol('borrow_requests', 'requested_return_date', 'DATE');   // ngày nhận lại người mượn đề nghị ban đầu (chỉ ghi khi admin chỉnh lại lúc bàn giao)
addCol('borrow_requests', 'handover_signed', 'INTEGER DEFAULT 0');
addCol('borrow_requests', 'return_signed', 'INTEGER DEFAULT 0');
db.exec("CREATE INDEX IF NOT EXISTS idx_borrow_user ON borrow_requests(user_id, status)");
db.exec("CREATE INDEX IF NOT EXISTS idx_borrow_due ON borrow_requests(status, expected_return_date)");

// --- 5. Đặt phòng: thêm trạng thái 'cancelled' (Đã hủy), gắn tài liệu, ký giao nhận ---
// "Đang diễn ra / Đã kết thúc" KHÔNG lưu: suy ra từ ngày giờ của buổi 'approved'.
if (!db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='room_bookings'").get().sql.includes("'cancelled'")) {
    rebuildTable('room_bookings', `
        CREATE TABLE __T__ (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            room_id INTEGER NOT NULL,
            teacher_id INTEGER NOT NULL,
            usage_date DATE NOT NULL,
            start_time TIME NOT NULL,
            end_time TIME NOT NULL,
            is_class_schedule INTEGER DEFAULT 1,     -- 1 = công bố lịch học cho lớp class_name
            class_name TEXT,
            lesson_name TEXT,
            purpose TEXT NOT NULL,
            status TEXT CHECK( status IN ('pending', 'approved', 'rejected', 'finished', 'cancelled') ) DEFAULT 'pending',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            attachment_name TEXT,
            admin_note TEXT, reject_reason TEXT, handled_at DATETIME, handled_by INTEGER,
            handed_at DATETIME, handed_by INTEGER, handover_note TEXT,
            returned_at DATETIME, returned_by INTEGER, return_note TEXT,
            handover_keys INTEGER, handover_condition TEXT, return_keys INTEGER, return_condition TEXT,
            material_id INTEGER REFERENCES materials(id),   -- "Tài liệu đính kèm" của yêu cầu / buổi học
            cancel_reason TEXT, cancelled_at DATETIME,
            handover_signed INTEGER DEFAULT 0, return_signed INTEGER DEFAULT 0,
            FOREIGN KEY (room_id) REFERENCES rooms(id),
            FOREIGN KEY (teacher_id) REFERENCES users(id)
        );`);
}
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_booking_room_date ON room_bookings(room_id, usage_date, status);
  CREATE INDEX IF NOT EXISTS idx_booking_teacher ON room_bookings(teacher_id, usage_date);
  CREATE INDEX IF NOT EXISTS idx_booking_class ON room_bookings(class_name, usage_date, status);
`);

// --- 6. Sự cố thiết bị (SC-0008): học sinh/giáo viên tự báo, không bắt buộc gắn phiếu mượn ---
if (!db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='equipment_incidents'").get().sql.includes("'malfunction'")) {
    rebuildTable('equipment_incidents', `
        CREATE TABLE __T__ (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            borrow_id INTEGER,                       -- NULL nếu báo ngoài phiếu mượn
            equipment_id INTEGER NOT NULL,
            kind TEXT CHECK( kind IN ('missing', 'damaged', 'malfunction', 'safety', 'other') ) NOT NULL,
            quantity INTEGER NOT NULL DEFAULT 1,
            note TEXT,
            status TEXT CHECK( status IN ('new', 'processing', 'resolved') ) DEFAULT 'new',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            created_by INTEGER,                      -- người báo / người ghi nhận
            attachment_name TEXT, attachment_data BLOB,
            title TEXT, result TEXT, next_check DATE, resolved_at DATETIME,
            source TEXT CHECK( source IN ('return_check', 'user_report') ) DEFAULT 'return_check',
            resolved_by INTEGER,
            FOREIGN KEY (borrow_id) REFERENCES borrow_requests(id),
            FOREIGN KEY (equipment_id) REFERENCES equipment(id)
        );`);
    db.exec("UPDATE equipment_incidents SET source = 'return_check' WHERE source IS NULL");
}
addCol('room_incidents', 'resolved_by', 'INTEGER');
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_eq_inc_status ON equipment_incidents(status, created_at);
  CREATE INDEX IF NOT EXISTS idx_eq_inc_equipment ON equipment_incidents(equipment_id, status);
  CREATE INDEX IF NOT EXISTS idx_room_inc_status ON room_incidents(status, created_at);
`);

// Bảo dưỡng định kỳ gắn với thiết bị cụ thể và chu kỳ lặp
addCol('equipment_maintenance', 'equipment_id', 'INTEGER REFERENCES equipment(id)');
addCol('equipment_maintenance', 'repeat_days', 'INTEGER');
db.exec("CREATE INDEX IF NOT EXISTS idx_maint_due ON equipment_maintenance(status, due_date)");

// --- 7. Tài liệu: phạm vi chia sẻ (lớp / toàn trường / riêng tư) ---
addCol('materials', 'visibility', "TEXT NOT NULL DEFAULT 'class' CHECK( visibility IN ('class', 'school', 'private') )");
addCol('materials', 'class_name', 'TEXT');          // lớp được chia sẻ khi visibility = 'class'
addCol('materials', 'updated_at', 'DATETIME');
addCol('materials', 'size_bytes', 'INTEGER');
addCol('materials', 'url', 'TEXT');                 // tài liệu dạng liên kết (format = 'Liên kết', content rỗng)
// Giáo viên liên hệ quản lý phòng STEM (lưu lịch sử; quản lý nhận thêm thông báo)
db.exec(`
  CREATE TABLE IF NOT EXISTS contact_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    topic TEXT NOT NULL,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE INDEX IF NOT EXISTS idx_contact_user ON contact_messages(user_id, id);
`);
// Quản lý trả lời tin liên hệ (người gửi nhận thông báo + email)
addCol('contact_messages', 'reply', 'TEXT');
addCol('contact_messages', 'replied_at', 'DATETIME');
addCol('contact_messages', 'replied_by', 'INTEGER');
// Thông báo "Liên hệ" cũ (tạo trước khi có popup) chưa có liên kết tới tin nhắn: gắn lại theo tiêu đề + thời điểm gửi
db.exec(`
  UPDATE notifications SET link = 'contact:' || (
      SELECT c.id FROM contact_messages c
      WHERE 'Giáo viên liên hệ: ' || c.subject = notifications.title
        AND ABS(strftime('%s', c.created_at) - strftime('%s', notifications.created_at)) <= 120
      ORDER BY c.id DESC LIMIT 1)
  WHERE category = 'Liên hệ' AND link IS NULL AND EXISTS (
      SELECT 1 FROM contact_messages c
      WHERE 'Giáo viên liên hệ: ' || c.subject = notifications.title
        AND ABS(strftime('%s', c.created_at) - strftime('%s', notifications.created_at)) <= 120);
`);
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_materials_author ON materials(author_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_materials_scope ON materials(visibility, class_name, created_at);
  CREATE INDEX IF NOT EXISTS idx_materials_booking ON materials(booking_id);
`);

// --- 8. Nhận xét buổi học ---
addCol('lesson_reviews', 'completed_at', 'DATETIME');

// --- 9. Diễn đàn: chủ đề nổi bật, lý do xử lý báo cáo, chỉ mục ---
db.exec(`
  CREATE TABLE IF NOT EXISTS forum_topics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,                       -- khớp forum_posts.topic
    sort_order INTEGER DEFAULT 0,
    is_active INTEGER DEFAULT 1
  );
`);
addCol('forum_reports', 'resolution', 'TEXT');       // "Mọi thao tác xử lý đều yêu cầu lý do"
db.exec(`
  CREATE INDEX IF NOT EXISTS idx_forum_comments_post ON forum_comments(post_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_forum_posts_author ON forum_posts(author_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_forum_posts_topic ON forum_posts(topic, status);
`);

// --- 10. Nhật ký hoạt động: "Lịch sử gần nhất" của thiết bị/phòng + nhật ký sử dụng phòng lab ---
db.exec(`
  CREATE TABLE IF NOT EXISTS activity_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    actor_id INTEGER,
    action TEXT NOT NULL,                            -- approve | reject | handover | return | stock_in | incident | resolve | hide_post ...
    entity_type TEXT NOT NULL,                       -- borrow_request | room_booking | equipment_incident | stock_in | forum_post ...
    entity_id INTEGER,
    equipment_id INTEGER,
    room_id INTEGER,
    summary TEXT,                                    -- vd. "Duyệt 1 thiết bị"
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (actor_id) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_log_equipment ON activity_logs(equipment_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_log_room ON activity_logs(room_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_log_entity ON activity_logs(entity_type, entity_id);
`);

// --- Dữ liệu khởi tạo tối thiểu (có trong thiết kế) ---
// Phòng mặc định chỉ tạo ở lần chạy đầu tiên (chưa từng có phòng nào). Admin xóa hết phòng rồi khởi động lại thì KHÔNG bị tạo lại.
if (!db.prepare("SELECT 1 FROM sqlite_sequence WHERE name = 'rooms'").get() && db.prepare('SELECT COUNT(*) AS c FROM rooms').get().c === 0) {
    db.prepare('INSERT INTO rooms (name) VALUES (?)').run('Phòng STEM 01');
}
const seedTopic = db.prepare("INSERT OR IGNORE INTO forum_topics (name, sort_order) VALUES (?, ?)");
['Lập trình & AI', 'Robot & tự động hóa', 'Thiết kế & in 3D'].forEach((n, i) => seedTopic.run(n, i + 1));

// --- 13. Báo cáo: thêm các loại thống kê (stock_stats, movement, usage_frequency, room_usage, teacher_usage) + sổ gửi báo cáo cấp trên ---
if (!db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='reports'").get().sql.includes("'teacher_plan'")) {
    rebuildTable('reports', `
        CREATE TABLE __T__ (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            type TEXT CHECK( type IN ('inventory', 'maintenance', 'stock_in', 'stock_stats', 'movement', 'usage_frequency', 'room_usage', 'teacher_usage', 'teacher_plan') ) NOT NULL,
            name TEXT NOT NULL,
            period_from DATE NOT NULL,
            period_to DATE NOT NULL,
            scope TEXT DEFAULT 'all',
            status TEXT CHECK( status IN ('draft', 'completed') ) DEFAULT 'draft',
            comment TEXT,
            proposal TEXT,
            data TEXT,
            created_by INTEGER,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            updated_at DATETIME,
            completed_at DATETIME,
            FOREIGN KEY (created_by) REFERENCES users(id)
        );`);
    db.exec("CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, created_at)");
}
db.exec(`
  CREATE TABLE IF NOT EXISTS report_submissions (          -- mỗi lần gửi báo cáo lên cấp trên
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id INTEGER NOT NULL,
    recipient TEXT NOT NULL,                               -- đơn vị / người nhận (vd. Ban giám hiệu, Phòng GD&ĐT)
    method TEXT CHECK( method IN ('file', 'email', 'paper') ) NOT NULL DEFAULT 'file',
    note TEXT,
    sent_by INTEGER,
    sent_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (report_id) REFERENCES reports(id)
  );
  CREATE INDEX IF NOT EXISTS idx_report_submissions ON report_submissions(report_id, sent_at);
`);

// --- 12. Diễn đàn: mục Tài liệu & liên kết do quản trị viên đăng (tệp hoặc đường dẫn), mọi người dùng đều xem được ---
db.exec(`
  CREATE TABLE IF NOT EXISTS forum_resources (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT CHECK( kind IN ('file', 'link') ) NOT NULL,
    title TEXT NOT NULL,
    description TEXT,
    topic TEXT,
    url TEXT,                                  -- kind = link
    filename TEXT,                             -- kind = file
    file_data BLOB,
    size_bytes INTEGER,
    status TEXT CHECK( status IN ('visible', 'deleted') ) DEFAULT 'visible',
    created_by INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (created_by) REFERENCES users(id)
  );
  CREATE INDEX IF NOT EXISTS idx_forum_resources ON forum_resources(status, created_at);
`);

// --- 11. Nhập kho hàng loạt (theo lô) + kế thừa số dư đầu năm học ---
db.exec(`
  CREATE TABLE IF NOT EXISTS stock_in_batches (            -- một lần nhập từ bảng tính (hiển thị LN-0003)
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    file_name TEXT,
    total_rows INTEGER DEFAULT 0,
    created_count INTEGER DEFAULT 0,                       -- thiết bị mới được tạo
    restock_count INTEGER DEFAULT 0,                       -- thiết bị đã có, được cộng thêm số lượng
    skipped_count INTEGER DEFAULT 0,                       -- dòng lỗi bị bỏ qua
    created_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS inventory_year_openings (     -- số dư đầu năm học kế thừa từ năm trước (không đụng vào số lượng thực của kho)
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    school_year TEXT NOT NULL,                             -- vd. 2026-2027
    equipment_id INTEGER NOT NULL,
    quantity INTEGER NOT NULL,                             -- tổng số lượng tại thời điểm kế thừa
    created_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (school_year, equipment_id),
    FOREIGN KEY (equipment_id) REFERENCES equipment(id)
  );
`);
addCol('equipment_stock_in', 'batch_id', 'INTEGER');
db.exec("CREATE INDEX IF NOT EXISTS idx_stock_in_batch ON equipment_stock_in(batch_id)");

const fkErrors = db.pragma('foreign_key_check');
if (fkErrors.length) console.error('[db] Cảnh báo khóa ngoại sau migration:', fkErrors.slice(0, 5));

module.exports = db;
