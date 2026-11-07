(function () {
    'use strict';
    const T = window.Teacher, { $, esc, fmtDate } = T;
    let data, selected = T.today(), week = T.monday(selected);
    document.addEventListener('shell:ready', e => { const name = e.detail.user.full_name; $('greeting').textContent = 'Chào ' + name.replace(/^(Thầy|Cô)\b/u, m => m.toLowerCase()); if (data) renderWeek(); });
    $('today-label').textContent = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'full', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date()) + ' · Sẵn sàng cho buổi thực hành hôm nay.';
    function renderWeek() {
        const end = T.addDays(week, 6);
        $('week-label').textContent = week.slice(0, 7) === end.slice(0, 7) ? `${week.slice(8)} – ${fmtDate(end)}` : `${fmtDate(week)} – ${fmtDate(end)}`;
        $('week-days').innerHTML = ['THỨ HAI', 'THỨ BA', 'THỨ TƯ', 'THỨ NĂM', 'THỨ SÁU', 'THỨ BẢY', 'CHỦ NHẬT'].map((label, i) => {
            const date = T.addDays(week, i), count = data.bookings.filter(b => b.usage_date === date && b.is_class_schedule && b.status !== 'pending').length;
            return `<button type="button" class="teacher-day" data-date="${date}" aria-pressed="${date === selected}" aria-label="${label}, ${fmtDate(date)}, ${count} buổi"><small>${label}</small><strong>${date.slice(8)}</strong><small>${count ? count + ' buổi' : '—'}</small></button>`;
        }).join('');
        $('selected-date').textContent = (selected === data.today ? 'Hôm nay, ' : '') + `${Number(selected.slice(8))} tháng ${Number(selected.slice(5, 7))}`;
        const lessons = data.bookings.filter(b => b.usage_date === selected && b.is_class_schedule && b.status !== 'pending');
        $('today-bookings').innerHTML = lessons.map(T.bookingCard).join('') || T.empty('Chưa có buổi dạy được xác nhận trong ngày này.');
    }
    async function load() {
        data = await T.request('/api/teacher/dashboard');
        const todayCount = data.bookings.filter(b => b.usage_date === data.today && b.is_class_schedule && b.status !== 'pending').length;
        $('stat-today').textContent = String(todayCount).padStart(2, '0');
        $('stat-today-detail').textContent = `Đã xác nhận phòng · ${todayCount} lớp học`;
        const pending = data.bookings.filter(b => b.status === 'pending');
        $('stat-pending').textContent = String(pending.length).padStart(2, '0');
        $('stat-pending-detail').textContent = pending.length ? `Yêu cầu cho ngày ${fmtDate(pending[0].usage_date).slice(0, 5)}` : 'Đang chờ quản lý xét duyệt';
        $('stat-reviews').textContent = String(data.reviews.length).padStart(2, '0');
        $('review-count').textContent = `${data.reviews.length} buổi`;
        $('review-tasks').innerHTML = data.reviews.slice(0, 3).map(b => `<div class="teacher-review-task"><h3>${esc(b.lesson_name)}</h3><small>${fmtDate(b.usage_date).slice(0, 5)} · Lớp ${esc(b.class_name)}</small><div><a class="btn-secondary" href="/teacher/reviews?id=${b.id}">Viết nhận xét</a></div></div>`).join('') || T.empty('Các buổi học đã được nhận xét đầy đủ.');
        $('pending-info').hidden = !pending.length;
        const next = pending[0];
        $('pending-info').innerHTML = `<h3>${pending.length} yêu cầu phòng đang chờ duyệt</h3>${next ? `<p>${esc(next.lesson_name || next.purpose)} · ${fmtDate(next.usage_date).slice(0, 5)}, ${esc(next.start_time)}</p><p>${next.class_name ? 'Lớp ' + esc(next.class_name) + ' · ' : ''}${esc(next.room_name)}</p>` : ''}<a class="teacher-link" href="/teacher/schedule?view=mine">Xem yêu cầu</a>`;
        $('recent-materials').innerHTML = data.materials.map(T.materialCard).join('') || T.empty('Chưa có tài liệu. Đăng tài liệu đầu tiên để chuẩn bị cho buổi dạy.');
        renderWeek();
    }
    $('week-days').addEventListener('click', e => { const b = e.target.closest('[data-date]'); if (b) { selected = b.dataset.date; renderWeek(); } });
    $('week-prev').addEventListener('click', () => { if (data) { week = T.addDays(week, -7); selected = week; renderWeek(); } });
    $('week-next').addEventListener('click', () => { if (data) { week = T.addDays(week, 7); selected = week; renderWeek(); } });
    $('today-bookings').addEventListener('click', e => { const b = e.target.closest('[data-booking]'); if (b) T.bookingDetail(data.bookings.find(x => x.id === Number(b.dataset.booking))); });
    $('recent-materials').addEventListener('click', async e => {
        const b = e.target.closest('[data-save]'); if (!b) return;
        b.disabled = true;
        try { const saved = b.getAttribute('aria-pressed') !== 'true'; await T.request(`/api/materials/${b.dataset.save}/save`, 'PUT', { saved }); b.setAttribute('aria-pressed', saved); b.setAttribute('aria-label', saved ? 'Bỏ lưu tài liệu' : 'Lưu tài liệu'); }
        catch (error) { T.message(error.message, true); } finally { b.disabled = false; }
    });
    T.load(load);
})();
