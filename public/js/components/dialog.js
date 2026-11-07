/* ===== components/dialog.js — ENGINE hộp thoại (modal) dùng chung =====
 *
 * Dùng trực tiếp:
 *   const dlg = Dialog.open({
 *     title: 'Ẩn bài viết',
 *     subtitle: 'Nội dung bị ẩn khỏi diễn đàn...',
 *     text: 'Đoạn mô tả ngắn phía trên form (tuỳ chọn)',
 *     size: 'md',                         // sm 520 · md 560 · lg 600 · xl 640 · xxl 680
 *     fields: [ ...xem bên dưới... ],
 *     hint: 'Dòng ghi chú nhỏ dưới form', hintSmall: true,
 *     extraActions: [{ label, variant: 'secondary'|'danger', closeFirst: true, onClick }],
 *     cancelLabel: 'Đóng',                // false = không hiện nút Đóng
 *     submit: { label: 'Xác nhận', variant: 'primary'|'danger', href: '/xxx' },  // bỏ qua = không có nút chính
 *     onSubmit: async (values, dlg) => { ... throw new Error('lỗi hiển thị trong modal') },
 *     onClose: () => {}
 *   });
 *
 * Field:  { type, name, label, value, placeholder, required, readonly, maxlength, showIf:{name,value}, validate(v, all) }
 *   type: text | email | password | number | date | textarea | select | radio | checkbox | file | row
 *   number  → min, max, integer          select/radio → options:[{value,label,disabled}]
 *   textarea → rows                       file → accept:['image/png'], maxSize (byte), hint, errorMessage
 *   row     → { type:'row', fields:[...] }  (xếp ngang 2 ô)
 *   Nội dung tĩnh (không phải ô nhập):
 *     { type:'badge', text, tone:'warning'|'success'|'error' }   { type:'heading', text }   { type:'note', text, small }   { type:'list', items:[...] }
 *     { type:'info', rows:[{label,value}] }   { type:'table', columns:[...], rows:[[...]] }
 *   submit.disabled = true → nút chính bị khoá (dùng khi chưa được phép thực hiện)
 *   size thêm: 'wide' (920), 'xxxl' (1040)
 *
 * Hầu hết trường hợp nên gọi preset trong dialogs.js (Dialogs.hidePost(...), Dialogs.deleteAccount(...)...).
 * Cần: /css/components/dialog.css (và base.css + components.css).
 */
(function () {
    'use strict';

    const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    ));

    const ICON_CLOSE = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/></svg>';
    const ICON_FILE = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/></svg>';

    const SIZE = { sm: 'modal-sm', md: 'modal-md', lg: 'modal-lg', xl: 'modal-xl', xxl: 'modal-xxl', xxxl: 'modal-3xl', wide: 'modal-wide' };
    // Loại nội dung chỉ để hiển thị, không phải ô nhập (không có giá trị, không kiểm tra)
    const STATIC = ['heading', 'note', 'info', 'list', 'table', 'badge'];
    const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

    const stack = [];   // các hộp thoại đang mở (cái cuối = trên cùng)
    let uid = 0;

    const flat = (fields) => fields
        .flatMap((f) => (f.type === 'row' ? f.fields : [f]))
        .filter((f) => !STATIC.includes(f.type));
    const labelOf = (f) => String(f.label || f.name || '');
    const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');

    /* ---------- Dựng HTML từng loại ô ---------- */
    function renderField(f, n) {
        if (f.type === 'row') {
            return `<div class="field-row">${f.fields.map((x) => renderField(x, n)).join('')}</div>`;
        }

        const type = f.type || 'text';

        /* --- nội dung tĩnh --- */
        if (type === 'heading') return `<div class="field-title">${esc(f.text)}</div>`;
        if (type === 'note') return `<div class="modal-hint${f.small ? ' sm' : ''}">${esc(f.text)}</div>`;
        if (type === 'badge') return `<span class="modal-badge${f.tone ? ' ' + esc(f.tone) : ''}">${esc(f.text)}</span>`;
        if (type === 'list') {
            return `<ul class="modal-list">${(f.items || []).map((i) => `<li>${esc(i)}</li>`).join('')}</ul>`;
        }
        if (type === 'info') {
            return `<dl class="info-lines">${(f.rows || []).map((r) =>
                `<div class="info-line"><dt>${esc(r.label)}</dt><dd>${esc(r.value)}</dd></div>`).join('')}</dl>`;
        }
        if (type === 'table') {
            const cols = f.columns || [];
            return `<div class="mtable-wrap"><table class="mtable">
                <thead><tr>${cols.map((c) => `<th scope="col">${esc(c)}</th>`).join('')}</tr></thead>
                <tbody>${(f.rows || []).map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
            </table></div>`;
        }

        const id = `dlg${n}-${f.name}`;
        const name = esc(f.name);
        const star = f.required ? ' *' : '';
        const show = f.showIf ? ` data-show-name="${esc(f.showIf.name)}" data-show-value="${esc(f.showIf.value)}"` : '';
        const wrap = ` data-field="${name}"${show}`;
        const label = `<span>${esc(labelOf(f))}${star}</span>`;

        const attrs = [
            `id="${id}"`, `name="${name}"`,
            f.placeholder ? `placeholder="${esc(f.placeholder)}"` : '',
            f.readonly ? 'readonly' : '',
            f.maxlength ? `maxlength="${Number(f.maxlength)}"` : '',
            `autocomplete="${esc(f.autocomplete || 'off')}"`
        ].filter(Boolean).join(' ');

        if (type === 'textarea') {
            return `<label class="field"${wrap} for="${id}">${label}<textarea ${attrs} rows="${Number(f.rows) || 4}">${esc(f.value)}</textarea></label>`;
        }

        if (type === 'select') {
            const ph = f.placeholder ? `<option value="">${esc(f.placeholder)}</option>` : '';
            const opts = (f.options || []).map((o) =>
                `<option value="${esc(o.value)}"${String(o.value) === String(f.value ?? '') ? ' selected' : ''}${o.disabled ? ' disabled' : ''}>${esc(o.label)}</option>`
            ).join('');
            return `<label class="field"${wrap} for="${id}">${label}<select id="${id}" name="${name}">${ph}${opts}</select></label>`;
        }

        if (type === 'radio') {
            const options = f.options || [];
            const first = options.find((o) => !o.disabled);
            const current = String(f.value ?? (first ? first.value : ''));
            return `<fieldset class="choice-group"${wrap}><legend class="sr-only">${esc(labelOf(f))}</legend>${
                options.map((o) => `<label class="choice${o.disabled ? ' disabled' : ''}"><input type="radio" name="${name}" value="${esc(o.value)}"${String(o.value) === current ? ' checked' : ''}${o.disabled ? ' disabled' : ''}><span>${esc(o.label)}</span></label>`).join('')
            }</fieldset>`;
        }

        if (type === 'checkbox') {
            return `<label class="choice"${wrap} for="${id}"><input type="checkbox" id="${id}" name="${name}"${f.value ? ' checked' : ''}><span>${esc(labelOf(f))}</span></label>`;
        }

        if (type === 'file') {
            const accept = Array.isArray(f.accept) ? ` accept="${esc(f.accept.join(','))}"` : '';
            return `<div class="field"${wrap}><span class="field-title">${esc(labelOf(f))}${star}</span>
                <div class="dropzone" tabindex="0" role="button" aria-label="${esc(labelOf(f))}">
                    <span class="dz-icon">${ICON_FILE}</span>
                    <span class="dz-title">Chọn tệp hoặc kéo thả vào đây</span>
                    <span class="dz-sub">${esc(f.hint || '')}</span>
                    <input type="file" id="${id}" name="${name}"${accept}>
                </div></div>`;
        }

        // text | email | password | number | date
        const extra = [
            type === 'number' && f.min != null ? `min="${Number(f.min)}"` : '',
            type === 'number' && f.max != null ? `max="${Number(f.max)}"` : '',
            type === 'number' ? 'inputmode="numeric"' : ''
        ].filter(Boolean).join(' ');
        const val = f.value == null ? '' : ` value="${esc(f.value)}"`;
        return `<label class="field"${wrap} for="${id}">${label}<input type="${type}" ${attrs} ${extra}${val}></label>`;
    }

    /* ---------- Mở hộp thoại ---------- */
    function open(cfg = {}) {
        const n = ++uid;
        const fields = cfg.fields || [];
        const list = flat(fields);
        const lastFocus = document.activeElement;
        const submit = cfg.submit || null;
        const variant = submit && submit.variant === 'danger' ? 'danger' : 'primary';
        const extras = cfg.extraActions || [];
        const dismissible = cfg.dismissible !== false;

        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.setAttribute('data-dialog', '');

        const submitHTML = !submit ? ''
            : submit.href
                ? `<a class="btn-${variant}" href="${esc(submit.href)}" data-dlg-submit>${esc(submit.label)}</a>`
                : `<button type="submit" class="btn-${variant}" data-dlg-submit${submit.disabled ? ' disabled' : ''}>${esc(submit.label)}</button>`;

        overlay.innerHTML = `
            <form class="modal ${SIZE[cfg.size] || 'modal-md'}" role="dialog" aria-modal="true" aria-labelledby="dlg-title-${n}" novalidate>
                <div class="modal-header">
                    <div class="modal-title-group">
                        <div class="modal-title" id="dlg-title-${n}">${esc(cfg.title)}</div>
                        ${cfg.subtitle ? `<div class="modal-sub">${esc(cfg.subtitle)}</div>` : ''}
                    </div>
                    <button type="button" class="icon-btn" data-dlg-close aria-label="Đóng">${ICON_CLOSE}</button>
                </div>
                ${(cfg.text || fields.length || cfg.hint || extras.length) ? `
                <div class="modal-fields">
                    ${cfg.text ? `<div class="modal-hint">${esc(cfg.text)}</div>` : ''}
                    ${fields.map((f) => renderField(f, n)).join('')}
                    ${cfg.hint ? `<div class="modal-hint${cfg.hintSmall ? ' sm' : ''}">${esc(cfg.hint)}</div>` : ''}
                    ${extras.length ? `<div class="modal-extra">${extras.map((x, i) =>
                        `<button type="button" class="${x.variant === 'danger' ? 'btn-danger' : 'btn-secondary'}" data-extra="${i}">${esc(x.label)}</button>`).join('')}</div>` : ''}
                </div>` : ''}
                <div class="form-error" role="alert" data-dlg-error hidden></div>
                <div class="modal-actions">
                    ${cfg.cancelLabel === false ? '<span></span>' : `<button type="button" class="btn-secondary" data-dlg-close>${esc(cfg.cancelLabel || 'Đóng')}</button>`}
                    ${submitHTML}
                </div>
            </form>`;

        document.body.appendChild(overlay);
        document.body.style.overflow = 'hidden';

        const form = overlay.querySelector('form');
        const errorBox = overlay.querySelector('[data-dlg-error]');
        const submitBtn = overlay.querySelector('button[data-dlg-submit]');
        let busy = false;
        let closed = false;

        const wrapperOf = (name) => form.querySelector(`[data-field="${(window.CSS && CSS.escape) ? CSS.escape(name) : name}"]`);
        const isHidden = (f) => { const w = wrapperOf(f.name); return !!(w && w.closest('[hidden]')); };

        /* --- ẩn / hiện ô phụ thuộc (showIf) --- */
        const syncVisibility = () => {
            form.querySelectorAll('[data-show-name]').forEach((w) => {
                const el = form.elements[w.dataset.showName];
                const cur = !el ? '' : (el.type === 'checkbox' ? String(el.checked) : el.value);
                w.hidden = cur !== w.dataset.showValue;
            });
        };
        syncVisibility();
        form.addEventListener('change', syncVisibility);

        /* --- đọc giá trị --- */
        const readValue = (f) => {
            const el = form.elements[f.name];
            if (!el) return undefined;
            switch (f.type || 'text') {
                case 'checkbox': return el.checked;
                case 'file': return (el.files && el.files[0]) || null;
                case 'number': return el.value === '' ? null : Number(el.value);
                case 'select':
                case 'radio': return el.value;
                default: return String(el.value).trim();
            }
        };

        const collect = () => {
            const values = {};
            list.forEach((f) => { if (!isHidden(f)) values[f.name] = readValue(f); });
            return values;
        };

        /* --- kiểm tra hợp lệ: trả về { field, message } hoặc null --- */
        const validate = (values) => {
            for (const f of list) {
                if (isHidden(f)) continue;
                const v = values[f.name];
                const L = labelOf(f).toLowerCase();
                const type = f.type || 'text';
                const empty = v === null || v === undefined || v === '' || v === false;

                if (f.required && empty) {
                    const message = type === 'checkbox'
                        ? (f.requiredMessage || 'Vui lòng xác nhận trước khi tiếp tục.')
                        : `Vui lòng ${['select', 'radio', 'file'].includes(type) ? 'chọn' : 'nhập'} ${L}.`;
                    return { field: f, message };
                }
                if (empty) continue;

                if (type === 'number') {
                    if (!Number.isFinite(v) || (f.integer && !Number.isInteger(v))) return { field: f, message: `${labelOf(f)} không hợp lệ.` };
                    if ((f.min != null && v < f.min) || (f.max != null && v > f.max)) {
                        const range = f.min != null && f.max != null ? `từ ${f.min} đến ${f.max}` : f.min != null ? `không nhỏ hơn ${f.min}` : `không lớn hơn ${f.max}`;
                        return { field: f, message: `${labelOf(f)} phải ${range}.` };
                    }
                }
                if (type === 'email' && !EMAIL_RE.test(v)) return { field: f, message: 'Email không hợp lệ.' };
                if (f.minLength && String(v).length < f.minLength) return { field: f, message: `${labelOf(f)} phải có ít nhất ${f.minLength} ký tự.` };
                if (type === 'file') {
                    const badType = Array.isArray(f.accept) && !f.accept.includes(v.type);
                    const tooBig = f.maxSize && v.size > f.maxSize;
                    if (badType || tooBig) return { field: f, message: f.errorMessage || `Tệp không hợp lệ (tối đa ${fmtSize(f.maxSize || 0)}).` };
                }
                if (typeof f.validate === 'function') {
                    const msg = f.validate(v, values);
                    if (msg) return { field: f, message: msg };
                }
            }
            return null;
        };

        const markInvalid = (f) => {
            const w = wrapperOf(f.name);
            const el = (w && w.querySelector('input:not([type=radio]):not([type=checkbox]):not([type=file]),textarea,select,.dropzone')) || (w && w.querySelector('input'));
            if (el) { el.setAttribute('aria-invalid', 'true'); el.focus(); }
        };

        const showError = (message, f) => {
            errorBox.textContent = message;
            errorBox.hidden = false;
            if (f) markInvalid(f);
        };
        const clearError = () => {
            errorBox.hidden = true;
            form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
        };
        form.addEventListener('input', () => { if (!errorBox.hidden) clearError(); });
        form.addEventListener('change', () => { if (!errorBox.hidden) clearError(); });

        /* --- đóng --- */
        const close = () => {
            if (closed) return;
            closed = true;
            const i = stack.indexOf(rec);
            if (i >= 0) stack.splice(i, 1);
            overlay.remove();
            if (!stack.length) {
                document.body.style.overflow = '';
                if (lastFocus && document.body.contains(lastFocus) && typeof lastFocus.focus === 'function') lastFocus.focus();
            }
            if (typeof cfg.onClose === 'function') cfg.onClose();
        };
        const requestClose = () => { if (!busy && dismissible) close(); };
        const rec = { overlay, requestClose };
        stack.push(rec);

        overlay.querySelectorAll('[data-dlg-close]').forEach((b) => b.addEventListener('click', () => { if (!busy) close(); }));

        // Bấm ra ngoài mới đóng (nhấn + nhả đều ở nền, tránh đóng nhầm khi bôi đen chữ)
        let downOnBackdrop = false;
        overlay.addEventListener('mousedown', (e) => { downOnBackdrop = e.target === overlay; });
        overlay.addEventListener('click', (e) => { if (e.target === overlay && downOnBackdrop) requestClose(); });

        /* --- nút phụ (vd: Cấp lại mật khẩu / Xóa tài khoản) --- */
        overlay.querySelectorAll('[data-extra]').forEach((b) => b.addEventListener('click', () => {
            const x = extras[Number(b.dataset.extra)];
            if (!x) return;
            if (x.closeFirst) close();
            if (typeof x.onClick === 'function') x.onClick(api);
        }));

        /* --- ô chọn tệp: bấm, Enter/Space, kéo thả --- */
        overlay.querySelectorAll('.dropzone').forEach((zone) => {
            const input = zone.querySelector('input[type=file]');
            const title = zone.querySelector('.dz-title');
            const sub = zone.querySelector('.dz-sub');
            const defTitle = title.textContent;
            const defSub = sub.textContent;
            const update = () => {
                const file = input.files && input.files[0];
                title.textContent = file ? file.name : defTitle;
                sub.textContent = file ? fmtSize(file.size) : defSub;
            };
            zone.addEventListener('click', () => input.click());
            zone.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.click(); } });
            input.addEventListener('click', (e) => e.stopPropagation());
            input.addEventListener('change', update);
            ['dragenter', 'dragover'].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.add('drag'); }));
            ['dragleave', 'drop'].forEach((ev) => zone.addEventListener(ev, (e) => { e.preventDefault(); zone.classList.remove('drag'); }));
            zone.addEventListener('drop', (e) => {
                if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
                    input.files = e.dataTransfer.files;
                    update();
                    input.dispatchEvent(new Event('change', { bubbles: true }));
                }
            });
        });

        // Ô chỉ-đọc (tên đăng nhập, mật khẩu tạm...) bấm vào là chọn hết để copy
        form.addEventListener('focusin', (e) => {
            if (e.target.matches && e.target.matches('input[readonly],textarea[readonly]')) e.target.select();
        });

        /* --- gửi --- */
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            if (busy || !submit || submit.href) return;

            clearError();
            const values = collect();
            const bad = validate(values);
            if (bad) return showError(bad.message, bad.field);

            if (typeof cfg.onSubmit !== 'function') { close(); return; }

            busy = true;
            if (submitBtn) submitBtn.disabled = true;
            try {
                const result = await cfg.onSubmit(values, api);
                if (result !== false) close();   // trả về false = giữ modal mở
            } catch (err) {
                showError((err && err.message) || 'Không thể thực hiện lúc này. Vui lòng thử lại.');
            } finally {
                busy = false;
                if (submitBtn) submitBtn.disabled = !!submit.disabled;
            }
        });

        /* --- giữ phím Tab trong modal --- */
        overlay.addEventListener('keydown', (e) => {
            if (e.key !== 'Tab' || stack[stack.length - 1] !== rec) return;
            const items = Array.from(overlay.querySelectorAll(FOCUSABLE)).filter((el) => el.offsetParent !== null);
            if (!items.length) return;
            const first = items[0];
            const last = items[items.length - 1];
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        });

        /* --- tiêu điểm ban đầu --- */
        const firstEditable = form.querySelector('input:not([readonly]):not([type=radio]):not([type=checkbox]):not([type=file]):not([type=hidden]),textarea:not([readonly]),select');
        const initial = (cfg.initialFocus && form.querySelector(cfg.initialFocus))
            || (firstEditable && firstEditable.offsetParent !== null ? firstEditable : null)
            || form.querySelector('.choice input:checked,.choice input')
            || overlay.querySelector('[data-dlg-submit]')
            || overlay.querySelector('.btn-secondary[data-dlg-close]');
        if (initial) initial.focus();

        const api = {
            el: overlay,
            close,
            values: collect,
            setError: (message) => showError(message),
            setBusy: (b) => { busy = !!b; if (submitBtn) submitBtn.disabled = !!b || !!submit.disabled; }
        };
        return api;
    }

    // Esc đóng hộp thoại trên cùng
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const top = stack[stack.length - 1];
        if (top) { e.stopPropagation(); top.requestClose(); }
    });

    const closeAll = () => { stack.slice().forEach((r) => r.requestClose()); };

    window.Dialog = { open, closeAll, isOpen: () => stack.length > 0 };
})();
