/* UI 小件：toast、模态框、二次确认。 */

let toastTimer = null;

export function toast(message, kind = 'info') {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = message;
  el.dataset.kind = kind;
  el.hidden = false;
  el.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
    toastTimer = setTimeout(() => { el.hidden = true; }, 220);
  }, 2200);
}

/**
 * 通用模态框。
 * @returns {Promise<boolean>} 用户是否确认
 */
export function openModal({
  title,
  body = '',
  confirmText = '确定',
  cancelText = '取消',
  danger = false,
  requireType = null,
  requireHint = '',
}) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-label="${escapeAttr(title)}">
        <h2 class="modal-title">${escapeAttr(title)}</h2>
        <div class="modal-body">${body}</div>
        ${requireType ? `<label class="modal-type">
            <span>${escapeAttr(requireHint || `请输入「${requireType}」以确认`)}</span>
            <input id="modalTypeInput" autocomplete="off" placeholder="${escapeAttr(requireType)}" />
          </label>` : ''}
        <div class="modal-actions">
          <button class="btn ghost" data-act="cancel">${escapeAttr(cancelText)}</button>
          <button class="btn ${danger ? 'danger' : 'primary'}" data-act="ok" ${requireType ? 'disabled' : ''}>${escapeAttr(confirmText)}</button>
        </div>
      </div>`;

    root.appendChild(overlay);
    requestAnimationFrame(() => overlay.classList.add('show'));

    const input = overlay.querySelector('#modalTypeInput');
    const okBtn = overlay.querySelector('[data-act="ok"]');
    if (input) {
      input.addEventListener('input', () => {
        okBtn.disabled = input.value.trim() !== requireType;
      });
      setTimeout(() => input.focus(), 60);
    } else {
      setTimeout(() => okBtn.focus(), 60);
    }

    const close = (value) => {
      overlay.classList.remove('show');
      document.removeEventListener('keydown', onKey);
      setTimeout(() => overlay.remove(), 180);
      resolve(value);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close(false);
      if (e.key === 'Enter' && !okBtn.disabled && document.activeElement === input) close(true);
    };

    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) close(false);
      const act = e.target.closest('[data-act]')?.dataset.act;
      if (act === 'cancel') close(false);
      if (act === 'ok' && !okBtn.disabled) close(true);
    });
    document.addEventListener('keydown', onKey);
  });
}

export async function confirmDialog({ title, body, confirmText = '确定', danger = false }) {
  return openModal({ title, body, confirmText, danger });
}

function escapeAttr(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}
