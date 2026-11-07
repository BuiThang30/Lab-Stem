/* ===== borrow_cart.js — giỏ phiếu mượn dùng chung giữa /student/equipment và /student/borrow-new =====
 * Lưu trong sessionStorage (theo tab, tự mất khi đóng tab → an toàn trên máy dùng chung).
 * Chỉ giữ equipment_id + số lượng; tên, tồn kho luôn lấy lại từ DB khi hiển thị. */
(function () {
    'use strict';
    const KEY = 'stem.borrowCart';

    function load() {
        const cart = new Map();
        try {
            const raw = JSON.parse(sessionStorage.getItem(KEY) || '[]');
            if (Array.isArray(raw)) raw.forEach(r => {
                const id = Number(r && r.id), qty = Number(r && r.qty);
                if (Number.isSafeInteger(id) && id > 0 && Number.isSafeInteger(qty) && qty > 0) cart.set(id, qty);
            });
        } catch (e) { /* dữ liệu hỏng → coi như giỏ trống */ }
        return cart;
    }

    function save(cart) {
        try { sessionStorage.setItem(KEY, JSON.stringify([...cart].map(([id, qty]) => ({ id, qty })))); } catch (e) { /* bỏ qua */ }
    }

    function clear() {
        try { sessionStorage.removeItem(KEY); } catch (e) { /* bỏ qua */ }
    }

    window.BorrowCart = { load, save, clear, URL: '/student/borrow-new' };
})();
