// Trang Quản lý tài khoản (/admin/accounts): danh sách, tìm kiếm, lọc, phân trang,
// và các thao tác Quản lý / Cấp lại mật khẩu / Xóa tài khoản (dùng preset trong dialogs.js).
// Đăng nhập, sidebar, chuông thông báo đã do app-shell.js xử lý.
(function () {
    'use strict';

    const { API, esc, roleLabel, api, fileToDataUrl, loadMeta } = window.AccountsUI;

    const $ = (id) => document.getElementById(id);
    const els = {
        search: $('acc-search'),
        summary: $('acc-summary'),
        table: $('acc-table'),
        list: $('acc-list'),
        count: $('acc-count'),
        pager: $('acc-pager')
    };

    const state = { filter: 'all', q: '', page: 1 };
    const rows = new Map();   // id → tài khoản đang hiển thị
    let seq = 0;              // bỏ qua phản hồi cũ khi người dùng gõ/lọc nhanh

    /* ---------- Trạng thái hiển thị ----------
       API chỉ trả active | inactive. "Cần hoàn thiện" = đang hoạt động nhưng chưa có email. */
    function statusOf(u) {
        if (u.status === 'inactive') return { key: 'inactive', label: 'Ngừng hoạt động', cls: 'badge-muted' };
        if (!u.email) return { key: 'incomplete', label: 'Cần hoàn thiện', cls: 'badge-warn' };
        return { key: 'active', label: 'Hoạt động', cls: 'badge-success' };
    }

    /* ---------- Vẽ danh sách ---------- */
    function rowHTML(u) {
        const st = statusOf(u);
        const action = u.status === 'inactive'
            ? `<button type="button" class="btn-danger sm" data-action="delete" data-id="${esc(u.id)}">Xóa tài khoản</button>`
            : `<button type="button" class="btn-secondary" data-action="manage" data-id="${esc(u.id)}">Quản lý</button>`;
        return `
            <div class="acc-row" role="row">
                <div>
                    <div class="acc-name">${esc(u.full_name)}</div>
                    <div class="acc-sub">${esc(u.username)}</div>
                </div>
                <div class="acc-wrap">${esc(roleLabel(u))}</div>
                <div class="acc-wrap">
                    <div>${u.email ? esc(u.email) : 'Chưa cập nhật email'}</div>
                    <div class="acc-sub">${u.phone ? esc(u.phone) : 'Chưa cập nhật SĐT'}</div>
                </div>
                <div><span class="badge ${st.cls}">${st.label}</span></div>
                <div>${action}</div>
            </div>`;
    }

    function renderEmpty(message, retry) {
        els.list.innerHTML = `<div class="acc-empty">${esc(message)}${retry ? '<div><button type="button" class="btn-secondary" data-action="retry">Thử lại</button></div>' : ''}</div>`;
        els.count.textContent = '';
        els.pager.hidden = true;
    }

    function renderPager(page, pages) {
        if (pages <= 1) { els.pager.hidden = true; return; }
        const nums = [];
        const from = Math.max(1, Math.min(page - 1, pages - 2));
        const to = Math.min(pages, from + 2);
        for (let i = from; i <= to; i++) nums.push(i);

        let html = `<button type="button" class="nav" data-page="${page - 1}"${page <= 1 ? ' disabled' : ''}>Trước</button>`;
        if (from > 1) html += `<button type="button" data-page="1">1</button>${from > 2 ? '<span class="gap">…</span>' : ''}`;
        nums.forEach((n) => { html += `<button type="button" data-page="${n}"${n === page ? ' aria-current="page"' : ''}>${n}</button>`; });
        if (to < pages) html += `${to < pages - 1 ? '<span class="gap">…</span>' : ''}<button type="button" data-page="${pages}">${pages}</button>`;
        html += `<button type="button" class="nav" data-page="${page + 1}"${page >= pages ? ' disabled' : ''}>Tiếp</button>`;
        els.pager.innerHTML = html;
        els.pager.hidden = false;
    }

    /* ---------- Tải dữ liệu ---------- */
    async function load() {
        const mine = ++seq;
        els.table.setAttribute('aria-busy', 'true');
        const qs = new URLSearchParams({ filter: state.filter, q: state.q, page: String(state.page) });
        try {
            const d = await api(`${API}?${qs}`);
            if (mine !== seq) return;

            const data = d.data || [];
            rows.clear();
            data.forEach((u) => rows.set(String(u.id), u));
            state.page = d.page || state.page;

            const s = d.stats || {};
            els.summary.textContent = `${s.total ?? d.total ?? 0} tài khoản · ${s.students ?? 0} học sinh · ${s.teachers ?? 0} giáo viên`;

            if (!data.length) {
                renderEmpty(state.q || state.filter !== 'all' ? 'Không tìm thấy tài khoản phù hợp.' : 'Chưa có tài khoản nào.');
            } else {
                els.list.innerHTML = data.map(rowHTML).join('');
                els.count.textContent = `Hiển thị ${data.length} / ${d.total ?? data.length} tài khoản`;
                renderPager(d.page || 1, d.pages || 1);
            }
        } catch (err) {
            if (mine !== seq) return;
            els.summary.textContent = '';
            renderEmpty(err.message || 'Không tải được danh sách tài khoản.', true);
        } finally {
            if (mine === seq) els.table.setAttribute('aria-busy', 'false');
        }
    }

    /* ---------- Cấp lại mật khẩu ---------- */
    function openReset(u) {
        Dialogs.passwordReset({
            fullName: u.full_name,
            username: u.username,
            emailAvailable: !!u.email,
            onSubmit: async (v) => {
                const body = { method: v.method };
                if (v.method === 'manual') body.password = v.password;
                const r = await api(`${API}/${u.id}/reset-password`, { method: 'POST', body });
                const password = r.data && r.data.password;
                // mở hộp thoại kết quả sau khi hộp thoại hiện tại tự đóng
                setTimeout(() => {
                    if (password) {
                        Dialogs.passwordResetDone({ fullName: u.full_name, username: u.username, password });
                    } else {
                        Dialog.open({
                            title: 'Đã cấp lại mật khẩu',
                            subtitle: `${u.full_name} · ${u.username}`,
                            size: 'md',
                            text: v.method === 'email'
                                ? `Thông tin đăng nhập mới đã được gửi tới ${u.email}. Mật khẩu cũ đã hết hiệu lực.`
                                : 'Mật khẩu mới đã được đặt. Mật khẩu cũ đã hết hiệu lực.'
                        });
                    }
                }, 60);
            }
        });
    }

    /* ---------- Xóa tài khoản ---------- */
    function openDelete(u) {
        const statusText = statusOf(u).label;
        if (Number(u.open_loans) > 0) {
            Dialogs.deleteAccount({ fullName: u.full_name, username: u.username, statusText, openLoans: true });
            return;
        }
        Dialogs.deleteAccount({
            fullName: u.full_name,
            username: u.username,
            statusText,
            onSubmit: async (v) => {
                try {
                    await api(`${API}/${u.id}`, { method: 'DELETE', body: { reason: v.reason } });
                } catch (err) {
                    // Server phát hiện còn phiếu mượn mở (dữ liệu trên màn hình đã cũ) → hiện hộp thoại bị khóa
                    if (err.status === 409 && err.code === 'OPEN_LOANS') {
                        setTimeout(() => Dialogs.deleteAccount({ fullName: u.full_name, username: u.username, statusText, openLoans: true }), 60);
                        load();
                        return;
                    }
                    throw err;
                }
                load();
            }
        });
    }

    /* ---------- Quản lý tài khoản ---------- */
    async function openManage(u) {
        const meta = await loadMeta();
        Dialogs.accountManage({
            fullName: u.full_name,
            code: u.code,
            // giáo viên không có lớp → không truyền danh sách lớp để ẩn ô "Lớp"
            classOptions: u.role === 'student' ? meta.classes : [],
            user: { full_name: u.full_name, class_name: u.class_name, status: u.status === 'inactive' ? 'inactive' : 'active', email: u.email, phone: u.phone },
            onSubmit: async (v) => {
                const body = { full_name: v.full_name, email: v.email, phone: v.phone, status: v.status };
                if (u.role === 'student' && v.class_name) body.class_name = v.class_name;
                if (v.id_photo) body.id_photo = await fileToDataUrl(v.id_photo);
                await api(`${API}/${u.id}`, { method: 'PUT', body });
                load();
            },
            onResetPassword: () => openReset(u),
            onDelete: () => openDelete(u)
        });
    }

    /* ---------- Sự kiện ---------- */
    els.list.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-action]');
        if (!btn) return;
        if (btn.dataset.action === 'retry') return load();
        const u = rows.get(btn.dataset.id);
        if (!u) return;
        if (btn.dataset.action === 'manage') openManage(u);
        if (btn.dataset.action === 'delete') openDelete(u);
    });

    document.querySelectorAll('.chip[data-filter]').forEach((chip) => {
        chip.addEventListener('click', () => {
            if (state.filter === chip.dataset.filter) return;
            state.filter = chip.dataset.filter;
            state.page = 1;
            document.querySelectorAll('.chip[data-filter]').forEach((c) => c.setAttribute('aria-pressed', String(c === chip)));
            load();
        });
    });

    let timer = null;
    els.search.addEventListener('input', () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
            const q = els.search.value.trim();
            if (q === state.q) return;
            state.q = q;
            state.page = 1;
            load();
        }, 300);
    });

    els.pager.addEventListener('click', (e) => {
        const b = e.target.closest('button[data-page]');
        if (!b || b.disabled) return;
        state.page = Number(b.dataset.page);
        load();
        window.scrollTo({ top: 0 });
    });

    load();
})();
