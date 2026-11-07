(function () {
    'use strict';
    const T = window.Teacher, { $, esc } = T;
    let filter = 'all', topic = '', page = 1, posts = [], revision = 0, timer;
    const roles = { teacher: 'Giáo viên', student: 'Học sinh', admin: 'Quản trị viên' };
    function postHTML(p) {
        const hidden = p.status !== 'visible';
        return `<article class="card" data-post="${p.id}"><div class="teacher-inline"><div class="avatar" aria-hidden="true">${esc(p.author_name.trim().charAt(0))}</div><div><h3>${esc(p.author_name)}</h3><small>${roles[p.author_role] || ''} · ${T.fmtDateTime(p.created_at)}</small></div></div>
            <h2>${esc(p.title)}</h2><p class="teacher-post-body">${esc(p.body)}</p>${p.topic ? `<span class="teacher-badge format">${esc(p.topic)}</span>` : ''}${p.attachment_name ? `<a class="forum-attachment" href="/api/forum/${p.id}/attachment" download>Tệp đính kèm: ${esc(p.attachment_name)}</a>` : ''}
            ${hidden ? `<p class="teacher-message error">Bài viết này đang bị ẩn. ${esc(p.mod_reason || 'Liên hệ quản lý để biết thêm.')}</p>` : `<div class="teacher-actions">
            <button type="button" class="btn-secondary" data-action="like" aria-pressed="${Boolean(p.liked)}">Thích · ${p.likes}</button><button type="button" class="btn-secondary" data-action="comments" aria-expanded="false" aria-controls="comments-${p.id}">Bình luận · ${p.comments}</button><button type="button" class="btn-secondary" data-action="save" aria-pressed="${Boolean(p.saved)}">${p.saved ? 'Đã lưu' : 'Lưu bài'}</button>${p.mine ? '<button type="button" class="btn-secondary forum-delete" data-action="delete">Xóa bài</button>' : '<button type="button" class="btn-secondary" data-action="report">Báo cáo</button>'}</div><section class="teacher-comments teacher-stack" id="comments-${p.id}" hidden></section>`}</article>`;
    }
    async function load(append = false) {
        const current = ++revision;
        const result = await T.request('/api/forum?' + new URLSearchParams({ filter, page, q: $('forum-search').value, topic }));
        if (current !== revision) return;
        posts = append ? posts.concat(result.data) : result.data;
        $('forum-list').innerHTML = posts.map(postHTML).join('') || T.empty('Chưa có bài viết phù hợp. Hãy chia sẻ câu hỏi hoặc kinh nghiệm của bạn.');
        $('forum-count').textContent = `${result.total} bài viết · Mới nhất trước`;
        $('forum-more').hidden = posts.length >= result.total;
        $('forum-topics').innerHTML = result.topics.map(t => `<div class="teacher-list-item"><h3>${esc(t.topic)}</h3><small>${t.count} bài viết</small></div>`).join('') || T.empty('Chưa có chủ đề.');
    }
    const refresh = () => { page = 1; T.load(() => load()); };
    document.querySelectorAll('#shell-content [data-filter]').forEach(b => b.addEventListener('click', () => { filter = b.dataset.filter; topic = b.dataset.topic; document.querySelectorAll('#shell-content [data-filter]').forEach(x => x.setAttribute('aria-pressed', String(x === b))); refresh(); }));
    $('forum-search').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(refresh, 250); });
    $('forum-more').addEventListener('click', async () => { $('forum-more').disabled = true; page++; try { await load(true); } catch (e) { page--; T.message(e.message, true); } finally { $('forum-more').disabled = false; } });
    // Popup viết bài dùng chung (Dialogs.writePost, nạp từ /js/components/dialogs.js); trang chưa nạp thì dùng hộp thoại cơ bản
    const submitPost = async values => { await T.request('/api/forum', 'POST', values); T.message('Đã đăng bài viết.'); refresh(); };
    $('write-post').addEventListener('click', () => window.Dialogs && Dialogs.writePost ? Dialogs.writePost({ onSubmit: submitPost }) : Dialog.open({ title: 'Viết bài', subtitle: 'Chia sẻ nội dung liên quan đến học tập và nghiên cứu STEM.', fields: [
        { name: 'title', label: 'Tiêu đề', required: true, maxlength: 200 },
        { type: 'select', name: 'topic', label: 'Chủ đề', options: ['Lập trình & AI', 'Robot & tự động hóa', 'Thiết kế & in 3D', 'Hoạt động STEM'].map(t => ({ value: t, label: t })) },
        { type: 'textarea', name: 'body', label: 'Nội dung', required: true, maxlength: 10000, rows: 7 }
    ], submit: { label: 'Đăng bài' }, onSubmit: submitPost }));
    async function comments(id) {
        const data = (await T.request(`/api/forum/${id}/comments`)).data;
        const section = $('comments-' + id);
        section.innerHTML = `<div>${data.map(c => `<div class="teacher-list-item"><h3>${esc(c.author_name)}</h3><small>${T.fmtDateTime(c.created_at)}</small><p class="teacher-post-body">${esc(c.body)}</p></div>`).join('') || T.empty('Chưa có bình luận.')}</div><form class="teacher-stack" data-comment-form="${id}"><label class="field"><span>Viết bình luận</span><textarea name="body" required maxlength="2000" rows="2"></textarea></label><div class="form-error" role="alert" hidden></div><div><button type="submit" class="btn-primary">Gửi bình luận</button></div></form>`;
        section.hidden = false;
        return data.length;
    }
    $('forum-list').addEventListener('click', async e => {
        const b = e.target.closest('[data-action]'); if (!b) return;
        const p = posts.find(p => p.id === Number(b.closest('[data-post]').dataset.post));
        const action = b.dataset.action;
        if (action === 'report') return Dialog.open({ title: 'Báo cáo bài viết', subtitle: p.title,
            fields: [{ type: 'textarea', name: 'reason', label: 'Lý do báo cáo', required: true, maxlength: 200, rows: 3 }], submit: { label: 'Gửi báo cáo' },
            onSubmit: async values => { await T.request(`/api/forum/${p.id}/report`, 'POST', values); T.message('Đã gửi báo cáo cho quản lý kiểm duyệt.'); } });
        if (action === 'delete') return Dialog.open({ title: 'Xóa bài viết của bạn?', subtitle: p.title,
            text: 'Bài viết sẽ bị gỡ khỏi diễn đàn cùng bình luận của bài. Bạn không thể hoàn tác thao tác này.', size: 'md',
            cancelLabel: 'Giữ lại bài viết', submit: { label: 'Xóa bài viết', variant: 'danger' },
            onSubmit: async () => {
                await T.request(`/api/forum/${p.id}`, 'DELETE');
                T.message('Đã xóa bài viết của bạn.');
                window.scrollTo({ top: 0, behavior: 'smooth' });
                refresh();
            } });
        b.disabled = true;
        try {
            if (action === 'comments') {
                const section = $('comments-' + p.id);
                if (!section.hidden) { section.hidden = true; b.setAttribute('aria-expanded', 'false'); }
                else { await comments(p.id); b.setAttribute('aria-expanded', 'true'); }
            } else {
                const key = action === 'like' ? 'liked' : 'saved', active = !p[key];
                await T.request(`/api/forum/${p.id}/${action}`, 'PUT', { active });
                p[key] = active; if (action === 'like') p.likes += active ? 1 : -1;
                b.setAttribute('aria-pressed', String(active));
                b.textContent = action === 'like' ? `Thích · ${p.likes}` : active ? 'Đã lưu' : 'Lưu bài';
                if (action === 'save' && filter === 'saved' && !active) refresh();
            }
        } catch (error) { T.message(error.message, true); } finally { b.disabled = false; }
    });
    $('forum-list').addEventListener('submit', async e => {
        const form = e.target.closest('[data-comment-form]'); if (!form) return;
        e.preventDefault(); const button = form.querySelector('button'), errorBox = form.querySelector('.form-error');
        button.disabled = true; errorBox.hidden = true;
        try {
            const id = Number(form.dataset.commentForm);
            await T.request(`/api/forum/${id}/comments`, 'POST', { body: form.elements.body.value });
            const count = await comments(id);
            const post = posts.find(p => p.id === id);
            if (post) post.comments = count;
            form.closest('[data-post]')?.querySelector('[data-action="comments"]')?.setAttribute('aria-expanded', 'true');
            const card = document.querySelector(`[data-post="${id}"]`);
            card.querySelector('[data-action="comments"]').textContent = `Bình luận · ${count}`;
            card.querySelector('textarea').focus();
        } catch (error) { errorBox.textContent = error.message; errorBox.hidden = false; button.disabled = false; }
    });
    T.load(() => load());
})();
