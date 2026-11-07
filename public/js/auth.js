document.getElementById('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    
    const username = document.getElementById('username').value;
    const password = document.getElementById('password').value;
    const errorMsg = document.getElementById('error-msg');
    
    try {
        const res = await fetch('/api/auth/login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        
        const data = await res.json();
        
        if (data.success) {
            const routes = {
                admin: '/admin/dashboard',
                teacher: '/teacher/dashboard',
                student: '/student/dashboard'
            };
            window.location.href = routes[data.role];
        } else {
            errorMsg.innerText = data.message;
            errorMsg.style.display = 'block';
        }
    } catch (err) {
        errorMsg.innerText = "Lỗi kết nối Server!";
        errorMsg.style.display = 'block';
    }
});
