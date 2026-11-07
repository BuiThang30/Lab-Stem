const isAuthenticated = (req, res, next) => {
    if (req.session.user) return next();
    return res.status(401).json({ success: false, message: 'Vui lòng đăng nhập.' });
};

const checkRole = (role) => {
    return (req, res, next) => {
        if (!req.session.user) {
            return res.status(401).json({ success: false, message: 'Vui lòng đăng nhập.' });
        }
        if (req.session.user.role !== role && !(role === 'teacher' && req.session.user.role === 'admin')) {
            return res.status(403).json({ success: false, message: 'Không có quyền truy cập.' });
        }
        next();
    };
};

module.exports = { isAuthenticated, checkRole };
