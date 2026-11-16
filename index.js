// Nạp biến môi trường từ file .env (GEMINI_API_KEY, GEMINI_MODEL, PORT...). Chưa cài dotenv thì bỏ qua, server vẫn chạy.
try { require('dotenv').config(); } catch (e) { /* chưa cài dotenv: dùng biến môi trường của hệ thống */ }

const express = require('express');
const session = require('express-session');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

app.use('/api/inventory', express.json({ limit: '9mb' }));
app.use('/api/admin/accounts', express.json({ limit: '9mb' }));
app.use('/api/materials', express.json({ limit: '8mb' }));
app.use('/api/student', express.json({ limit: '9mb' }));   // báo sự cố có tệp đính kèm
app.use('/api/forum', express.json({ limit: '9mb' }));     // bài viết có tệp đính kèm

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(session({
    secret: 'stem-lab-secret-key-2026', 
    resave: false,
    saveUninitialized: false,
    cookie: { secure: false },
}));

// Ảnh thiết bị đã tải lên
app.use('/uploads', express.static(path.join(__dirname, 'uploads'), {
    index: false,
    setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff')
}));

app.use(express.static(path.join(__dirname, 'public'), {
    index: false,
    extensions: ['html'] 
}));

// API Routes (đã gộp đầy đủ)
app.use('/api/auth', require('./routes/apiAuth'));
app.use('/api/bookings', require('./routes/apiBooking'));
app.use('/api/profile', require('./routes/apiProfile'));
app.use('/api/admin/rooms', require('./routes/apiRooms'));
app.use('/api/admin/accounts', require('./routes/apiAdminAccounts')); 
app.use('/api/admin', require('./routes/apiAdmin'));                 
app.use('/api/requests', require('./routes/apiRequests'));           
app.use('/api/handoffs', require('./routes/apiHandoffs'));           
app.use('/api/schedule', require('./routes/apiSchedule'));           
app.use('/api/inventory', require('./routes/apiInventory'));         
app.use('/api/issues', require('./routes/apiIssues'));               
app.use('/api/moderation', require('./routes/apiModeration'));     
app.use('/api/reports', require('./routes/apiReports'));           
app.use('/api/notifications', require('./routes/apiNotifications')); 
app.use('/api/teacher', require('./routes/apiTeacher'));
app.use('/api/student', require('./routes/apiStudent'));
app.use('/api/materials', require('./routes/apiMaterials'));
app.use('/api/forum', require('./routes/apiForum'));


app.get('/', (req, res) => {
    res.redirect('/login');
});

// URL Routing cho thư mục gốc (vd: /login)
app.get('/:page', (req, res, next) => {
    if (req.originalUrl.startsWith('/api')) return next(); 

    const filePath = path.join(__dirname, 'public', `${req.params.page}.html`);
    res.sendFile(filePath, (err) => {
        if (err) res.status(404).send('<h1>404: Trang không tồn tại</h1>');
    });
});

// URL Routing cho thư mục con (vd: /teacher/schedule, /student/dashboard)
app.get('/:role/:page', (req, res, next) => {
    if (req.originalUrl.startsWith('/api')) return next();

    const filePath = path.join(__dirname, 'public', req.params.role, `${req.params.page}.html`);
    res.sendFile(filePath, (err) => {
        if (err) res.status(404).send('<h1>404: Trang không tồn tại</h1>');
    });
});

app.listen(PORT, error => {
    if (error) {
        console.error('Không thể khởi động server:', error.message);
        process.exitCode = 1;
        return;
    }
    require('./db/jobs').start();
    console.log(`Server running at: http://localhost:${PORT}`);
});
