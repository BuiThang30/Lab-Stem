# API cho 3 trang Tài khoản (chưa có trong backend)

Giao diện đã gọi sẵn các endpoint dưới đây. Tất cả nằm sau `isAuthenticated, checkRole('admin')`.
Mọi phản hồi dạng `{ success: true|false, message?, code?, ... }`. Lỗi trả đúng HTTP status; UI hiển thị `message`.

| Trang / thao tác | Request | Response thành công |
|---|---|---|
| Danh sách | `GET /api/admin/accounts?filter=all\|student\|teacher\|inactive&q=&page=` | `{ stats:{total,students,teachers}, data:[user], total, page, pages }` (10 dòng/trang như `apiInventory`) |
| Lớp cho ô chọn lớp | `GET /api/admin/accounts/meta` | `{ classes:["10A1","11A1",...] }` |
| Tạo tài khoản | `POST /api/admin/accounts` body: `role, full_name, class_name?, username, email, phone, password_mode: generate\|manual\|email, password? (manual), must_change_password, id_photo? (data URL JPG/PNG ≤5MB)` | `{ data:{ id, username, password? } }` — `password` chỉ trả khi `generate` |
| Sửa (Quản lý) | `PUT /api/admin/accounts/:id` body: `full_name, email, status: active\|inactive, class_name?, id_photo?` | `{ success:true }` |
| Cấp lại mật khẩu | `POST /api/admin/accounts/:id/reset-password` body: `method: generate\|manual\|email, password?` | `{ data:{ password? } }` |
| Xóa | `DELETE /api/admin/accounts/:id` body: `{ reason }` | `{ success:true }` |
| Tải tệp mẫu | `GET /api/admin/accounts/template` | file `.xlsx` (cột: Mã HS/GV, Họ và tên, Vai trò, Lớp, Email, Tên đăng nhập) |

`user` trong danh sách: `{ id, code, full_name, username, role:'student'|'teacher', class_name, email, status:'active'|'inactive', open_loans }`

Mã lỗi UI đang xử lý riêng:
- `409 USERNAME_TAKEN` / `409 EMAIL_TAKEN` (tạo) → hiện lỗi ngay dưới ô tương ứng.
- `409 OPEN_LOANS` (xóa) → hiện hộp thoại "còn phiếu mượn chưa hoàn tất". Danh sách cũng có thể gửi `open_loans > 0` để khóa nút xóa từ đầu.

Cần bổ sung ở backend:
- Bảng `users` chưa có cột `status` (active/inactive), `code` (mã HS/GV), `must_change_password`.
- `index.js`: ảnh thẻ gửi dạng base64 → thêm `app.use('/api/admin/accounts', express.json({ limit: '9mb' }))` **trước** `express.json()` (giống `/api/inventory`).
- "Cần hoàn thiện" do giao diện tự suy ra: đang `active` nhưng chưa có email.

## Nhập từ bảng tính (bước 2–4)

Tệp `.xlsx/.csv` được đọc và kiểm tra **ngay trên trình duyệt** (SheetJS + `accounts_import_core.js`), nên máy chủ không nhận tệp.
Giao diện chỉ gửi các dòng đã hợp lệ. Thêm `?mock=1` vào địa chỉ trang để chạy thử khi backend chưa có.

| Thao tác | Request | Response thành công |
|---|---|---|
| Tìm dòng đã tồn tại | `POST /api/admin/accounts/import/check` body `{ codes:[], usernames:[], emails:[] }` | `{ data:{ existing:{ codes:[], usernames:[], emails:[] } } }` — so khớp không phân biệt hoa/thường |
| Mở đợt nhập | `POST /api/admin/accounts/import/batches` body `{ file_name, sheet, total, password_mode:"generate", must_change_password:true }` | `{ data:{ id, code:"NH-0014" } }` |
| Tạo một lô dòng | `POST /api/admin/accounts/import/batches/:id/rows` body `{ rows:[{ row, code, full_name, role, class_name, email, username }] }` (tối đa 20 dòng/lần) | `{ data:{ results:[{ row, status:"created"\|"skipped"\|"failed", username?, password?, message? }] } }` |

Quy ước cho backend:
- `row` là số dòng trong tệp Excel; dùng để ghép kết quả về đúng dòng.
- `created` kèm `password` ngẫu nhiên riêng từng tài khoản (chỉ chữ và số) và đặt `must_change_password = true`. Mật khẩu **chỉ trả một lần**, không lưu dạng rõ.
- `skipped` = mã HS/GV hoặc tên đăng nhập đã có → **không ghi đè**.
- `failed` = lỗi tạm thời; giao diện cho "Thử lại". Nên idempotent theo `(batch id, row)`: gửi lại dòng đã tạo thì trả `skipped`, không tạo trùng.
- Tên đăng nhập do giao diện gửi sẵn: lấy từ cột Tên đăng nhập, nếu trống dùng mã HS/GV viết thường (`[a-z0-9._-]{3,50}`). Máy chủ vẫn phải kiểm tra lại mọi ràng buộc.
- Giới hạn 2.000 dòng mỗi lần nhập (giao diện chặn trước). Nên ghi `Mã đợt nhập` vào nhật ký/báo cáo.

Lưu ý triển khai: trang đang nạp SheetJS 0.18.5 từ cdnjs. Bản này có lỗ hổng đã biết (prototype pollution, ReDoS), nên nên tải bản mới từ https://cdn.sheetjs.com về đặt trong `public/js/vendor/` và sửa thẻ `<script>` trong `accounts-import.html`.
