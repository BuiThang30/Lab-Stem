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
        try { sessionStorage.removeItem(KEY); sessionStorage.removeItem('stem.borrowDraft'); } catch (e) { /* bỏ qua */ }
    }

    /* Bản nháp mục đích + ghi chú (từ gợi ý AI) chuyển sang form tạo phiếu; đọc xong là xóa. */
    const DRAFT = 'stem.borrowDraft';
    function setDraft(d) {
        try { sessionStorage.setItem(DRAFT, JSON.stringify({ purpose: String(d.purpose || ''), note: String(d.note || '') })); } catch (e) { /* bỏ qua */ }
    }
    function takeDraft() {
        try {
            const d = JSON.parse(sessionStorage.getItem(DRAFT) || 'null');
            sessionStorage.removeItem(DRAFT);
            return d && typeof d === 'object' ? { purpose: String(d.purpose || ''), note: String(d.note || '') } : null;
        } catch (e) { return null; }
    }

    window.BorrowCart = { load, save, clear, setDraft, takeDraft, URL: '/student/borrow-new' };
})();
