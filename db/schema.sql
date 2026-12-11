-- ===== Cơ sở dữ liệu STEM Lab (SQLite) — lược đồ sinh từ db/database.js sau toàn bộ migration =====
-- Dùng: sqlite3 db/stem_lab.db < schema.sql   (hoặc cứ chạy server, database.js tự tạo/ nâng cấp)
PRAGMA foreign_keys = ON;

CREATE TABLE users (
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
  , phone TEXT, code TEXT, status TEXT NOT NULL DEFAULT 'active' CHECK( status IN ('active', 'locked') ), must_change_password INTEGER NOT NULL DEFAULT 0, password_changed_at DATETIME, last_login_at DATETIME, created_by INTEGER);

CREATE TABLE rooms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,
    capacity INTEGER,
    status TEXT DEFAULT 'active'
  );

CREATE TABLE equipment (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    category TEXT,
    total_quantity INTEGER NOT NULL,
    available_quantity INTEGER NOT NULL,
    status TEXT DEFAULT 'available'
  , location TEXT, description TEXT, specs TEXT, image TEXT, managed_by INTEGER, maintenance_quantity INTEGER NOT NULL DEFAULT 0, usage_notes TEXT, updated_at DATETIME);

CREATE TABLE borrow_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ticket_code TEXT UNIQUE NOT NULL,
    user_id INTEGER NOT NULL,
    expected_return_date DATE NOT NULL,
    purpose TEXT,
    status TEXT CHECK( status IN ('pending', 'approved', 'rejected', 'borrowing', 'returned', 'overdue', 'cancelled') ) DEFAULT 'pending',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP, borrow_date DATE, note TEXT, admin_note TEXT, reject_reason TEXT, handled_at DATETIME, handled_by INTEGER, handed_at DATETIME, handed_by INTEGER, handover_note TEXT, returned_at DATETIME, returned_by INTEGER, cancel_reason TEXT, cancelled_at DATETIME, return_note TEXT, title TEXT, requested_return_date DATE, handover_signed INTEGER DEFAULT 0, return_signed INTEGER DEFAULT 0, stock_reserved INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

CREATE TABLE borrow_request_items (
    request_id INTEGER NOT NULL,
    equipment_id INTEGER NOT NULL,
    quantity INTEGER NOT NULL, delivered_qty INTEGER, delivered_condition TEXT, returned_qty INTEGER DEFAULT 0, returned_condition TEXT,
    PRIMARY KEY (request_id, equipment_id),
    FOREIGN KEY (request_id) REFERENCES borrow_requests(id) ON DELETE CASCADE,
    FOREIGN KEY (equipment_id) REFERENCES equipment(id)
  );

CREATE TABLE notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    category TEXT NOT NULL,
    is_read INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP, link TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id)
  );

CREATE TABLE room_incidents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    booking_id INTEGER NOT NULL,
    room_id INTEGER NOT NULL,
    category TEXT NOT NULL,
    description TEXT NOT NULL,
    action TEXT,
    status TEXT CHECK( status IN ('new', 'processing', 'resolved') ) DEFAULT 'new',
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    created_by INTEGER, result TEXT, next_check DATE, resolved_at DATETIME, resolved_by INTEGER,
    FOREIGN KEY (booking_id) REFERENCES room_bookings(id),
    FOREIGN KEY (room_id) REFERENCES rooms(id)
  );

CREATE TABLE equipment_stock_in (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    equipment_id INTEGER NOT NULL,
    quantity INTEGER NOT NULL,
    received_date DATE NOT NULL,
    source TEXT,
    created_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP, note TEXT, batch_id INTEGER,
    FOREIGN KEY (equipment_id) REFERENCES equipment(id)
  );

CREATE TABLE equipment_maintenance (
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
  , equipment_id INTEGER REFERENCES equipment(id), repeat_days INTEGER);

CREATE TABLE forum_posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    topic TEXT,
    status TEXT CHECK( status IN ('visible', 'hidden', 'deleted') ) DEFAULT 'visible',
    mod_reason TEXT,
    moderated_by INTEGER,
    moderated_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP, attachment_name TEXT, attachment_data BLOB,
    FOREIGN KEY (author_id) REFERENCES users(id)
  );

CREATE TABLE forum_comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    author_id INTEGER NOT NULL,
    body TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (post_id) REFERENCES forum_posts(id),
    FOREIGN KEY (author_id) REFERENCES users(id)
  );

CREATE TABLE forum_likes (
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    PRIMARY KEY (post_id, user_id),
    FOREIGN KEY (post_id) REFERENCES forum_posts(id)
  );

CREATE TABLE forum_saves (
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    PRIMARY KEY (post_id, user_id),
    FOREIGN KEY (post_id) REFERENCES forum_posts(id)
  );

CREATE TABLE forum_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    reporter_id INTEGER NOT NULL,
    reason TEXT NOT NULL,
    detail TEXT,
    status TEXT CHECK( status IN ('open', 'dismissed', 'actioned') ) DEFAULT 'open',
    handled_by INTEGER,
    handled_at DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP, resolution TEXT,
    FOREIGN KEY (post_id) REFERENCES forum_posts(id),
    FOREIGN KEY (reporter_id) REFERENCES users(id)
  );

CREATE TABLE lesson_reviews (
    booking_id INTEGER PRIMARY KEY REFERENCES room_bookings(id),
    attendance TEXT,
    content TEXT NOT NULL DEFAULT '',
    comment TEXT NOT NULL DEFAULT '',
    status TEXT CHECK(status IN ('draft', 'completed')) DEFAULT 'draft',
    incident_id INTEGER REFERENCES room_incidents(id),
    incident_text TEXT,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  , completed_at DATETIME);

CREATE TABLE materials (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    author_id INTEGER NOT NULL REFERENCES users(id),
    booking_id INTEGER REFERENCES room_bookings(id),
    title TEXT NOT NULL,
    description TEXT,
    filename TEXT NOT NULL,
    format TEXT NOT NULL,
    content BLOB NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  , visibility TEXT NOT NULL DEFAULT 'class' CHECK( visibility IN ('class', 'school', 'private') ), class_name TEXT, updated_at DATETIME, size_bytes INTEGER, url TEXT);

CREATE TABLE material_saves (
    material_id INTEGER NOT NULL REFERENCES materials(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    PRIMARY KEY (material_id, user_id)
  );

CREATE TABLE notification_preferences (
    user_id INTEGER PRIMARY KEY REFERENCES users(id),
    requests INTEGER NOT NULL DEFAULT 1,
    schedule INTEGER NOT NULL DEFAULT 1,
    reminders INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE user_sessions (        -- "Phiên đăng nhập": thiết bị hiện tại / đang hoạt động
    id TEXT PRIMARY KEY,                             -- hash của session token
    user_id INTEGER NOT NULL,
    device TEXT,
    ip TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    last_seen_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    revoked_at DATETIME,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

CREATE TABLE account_imports (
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

CREATE TABLE account_import_rows (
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

CREATE TABLE "room_bookings" (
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
        );

CREATE TABLE "equipment_incidents" (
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
        );

CREATE TABLE contact_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id),
    topic TEXT NOT NULL,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE forum_topics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL UNIQUE,                       -- khớp forum_posts.topic
    sort_order INTEGER DEFAULT 0,
    is_active INTEGER DEFAULT 1
  );

CREATE TABLE activity_logs (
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

CREATE TABLE "reports" (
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
        );

CREATE TABLE report_submissions (          -- mỗi lần gửi báo cáo lên cấp trên
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id INTEGER NOT NULL,
    recipient TEXT NOT NULL,                               -- đơn vị / người nhận (vd. Ban giám hiệu, Phòng GD&ĐT)
    method TEXT CHECK( method IN ('file', 'email', 'paper') ) NOT NULL DEFAULT 'file',
    note TEXT,
    sent_by INTEGER,
    sent_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (report_id) REFERENCES reports(id)
  );

CREATE TABLE forum_resources (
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

CREATE TABLE stock_in_batches (            -- một lần nhập từ bảng tính (hiển thị LN-0003)
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    file_name TEXT,
    total_rows INTEGER DEFAULT 0,
    created_count INTEGER DEFAULT 0,                       -- thiết bị mới được tạo
    restock_count INTEGER DEFAULT 0,                       -- thiết bị đã có, được cộng thêm số lượng
    skipped_count INTEGER DEFAULT 0,                       -- dòng lỗi bị bỏ qua
    created_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE inventory_year_openings (     -- số dư đầu năm học kế thừa từ năm trước (không đụng vào số lượng thực của kho)
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    school_year TEXT NOT NULL,                             -- vd. 2026-2027
    equipment_id INTEGER NOT NULL,
    quantity INTEGER NOT NULL,                             -- tổng số lượng tại thời điểm kế thừa
    created_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (school_year, equipment_id),
    FOREIGN KEY (equipment_id) REFERENCES equipment(id)
  );

CREATE INDEX idx_noti_user ON notifications(user_id, is_read, created_at);

CREATE INDEX idx_forum_reports_post ON forum_reports(post_id, status);

CREATE INDEX idx_forum_posts_status ON forum_posts(status, created_at);

CREATE UNIQUE INDEX idx_users_code ON users(code);

CREATE INDEX idx_users_role_class ON users(role, class_name);

CREATE INDEX idx_sessions_user ON user_sessions(user_id, revoked_at);

CREATE INDEX idx_import_rows_status ON account_import_rows(import_id, status);

CREATE INDEX idx_equipment_category ON equipment(category);

CREATE INDEX idx_borrow_user ON borrow_requests(user_id, status);

CREATE INDEX idx_borrow_due ON borrow_requests(status, expected_return_date);

CREATE INDEX idx_booking_room_date ON room_bookings(room_id, usage_date, status);

CREATE INDEX idx_booking_teacher ON room_bookings(teacher_id, usage_date);

CREATE INDEX idx_booking_class ON room_bookings(class_name, usage_date, status);

CREATE INDEX idx_eq_inc_status ON equipment_incidents(status, created_at);

CREATE INDEX idx_eq_inc_equipment ON equipment_incidents(equipment_id, status);

CREATE INDEX idx_room_inc_status ON room_incidents(status, created_at);

CREATE INDEX idx_maint_due ON equipment_maintenance(status, due_date);

CREATE INDEX idx_contact_user ON contact_messages(user_id, id);

CREATE INDEX idx_materials_author ON materials(author_id, created_at);

CREATE INDEX idx_materials_scope ON materials(visibility, class_name, created_at);

CREATE INDEX idx_materials_booking ON materials(booking_id);

CREATE INDEX idx_forum_comments_post ON forum_comments(post_id, created_at);

CREATE INDEX idx_forum_posts_author ON forum_posts(author_id, created_at);

CREATE INDEX idx_forum_posts_topic ON forum_posts(topic, status);

CREATE INDEX idx_log_equipment ON activity_logs(equipment_id, created_at);

CREATE INDEX idx_log_room ON activity_logs(room_id, created_at);

CREATE INDEX idx_log_entity ON activity_logs(entity_type, entity_id);

CREATE INDEX idx_reports_status ON reports(status, created_at);

CREATE INDEX idx_report_submissions ON report_submissions(report_id, sent_at);

CREATE INDEX idx_forum_resources ON forum_resources(status, created_at);

CREATE INDEX idx_stock_in_batch ON equipment_stock_in(batch_id);

-- ===== Dữ liệu khởi tạo (giống database.js khi DB trống) =====
INSERT OR IGNORE INTO users (username, password, role, full_name) VALUES ('admin', '$2b$10$E0izllpHVV8ZCOKVcU2ZL.wacCRZX87AztMGYX/yD1b/vnAEhtk/y', 'admin', 'Quản trị viên');   -- mật khẩu: admin123 (đổi ngay sau khi đăng nhập)
INSERT OR IGNORE INTO rooms (name, status) VALUES ('Phòng STEM 01', 'active');
INSERT OR IGNORE INTO forum_topics (name, sort_order) VALUES ('Lập trình & AI', 1), ('Robot & tự động hóa', 2), ('Thiết kế & in 3D', 3);
