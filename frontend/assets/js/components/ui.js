// ui.js: toasts, dialogs, loading states and form helpers.
import { h, mount } from '../core/dom.js';

let toastHost;
export function toast(message, type = 'info', ms = 3500) {
  if (!toastHost) toastHost = document.body.appendChild(h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }));
  const el = toastHost.appendChild(h('div', { class: `toast ${type}`, text: message }));
  setTimeout(() => el.remove(), ms);
}

/** Runs an async action while showing a spinner on the button. */
export async function busy(button, fn) {
  const label = button.textContent;
  button.disabled = true;
  mount(button, h('span', { class: 'spin', 'aria-hidden': 'true' }), label);
  try { return await fn(); } finally {
    button.disabled = false;
    mount(button, label);
  }
}

export function alertBox(type, message) {
  return h('div', { class: `alert ${type}`, role: type === 'error' ? 'alert' : 'status', text: message });
}

/** Shows (or clears) a message inside a container element. */
export function showMessage(container, type, message) {
  mount(container, message ? alertBox(type, message) : null);
}

export function dialog({ title, body, actions = [], wide = false }) {
  return new Promise((resolve) => {
    const close = (value) => { back.remove(); document.removeEventListener('keydown', onKey); resolve(value); };
    const onKey = (e) => { if (e.key === 'Escape') close(null); };
    const back = h('div', { class: 'modal-back', onClick: (e) => { if (e.target === back) close(null); } },
      h('div', { class: `modal${wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('h2', { text: title }),
        typeof body === 'string' ? h('p', { class: 'muted', text: body }) : body,
        actions.length ? h('div', { class: 'actions' },
          actions.map((a) => h('button', { class: `btn ${a.primary ? 'primary' : ''} ${a.danger ? 'danger' : ''}`, text: a.label, onClick: () => close(a.value) }))) : null));
    document.body.appendChild(back);
    document.addEventListener('keydown', onKey);
    back.querySelector('.btn.primary, .btn')?.focus();
  });
}

export function confirmDialog(title, body, okLabel = 'Confirm', { danger = false } = {}) {
  return dialog({ title, body, actions: [{ label: 'Cancel', value: false }, { label: okLabel, value: true, primary: !danger, danger }] })
    .then(Boolean);
}

export function loadingPage(text = 'Loading…') {
  return h('div', { class: 'loading-page' }, h('div', { class: 'spin', 'aria-hidden': 'true' }), h('div', { text }));
}

export function errorState(err, retry) {
  return h('div', { class: 'card empty-state' },
    h('h3', { text: 'Something went wrong' }),
    h('p', { text: err?.message || 'Please try again.' }),
    retry ? h('button', { class: 'btn primary', text: 'Try again', onClick: retry }) : null);
}

export function field({ label, id, hint, input }) {
  const control = input.input || input; // password fields are wrapped together with a Show button
  control.id = control.id || id;
  const hintEl = hint ? h('div', { class: 'hint', id: `${control.id}-hint`, text: hint }) : null;
  if (hintEl) control.setAttribute('aria-describedby', hintEl.id);
  return h('div', { class: 'field' }, h('label', { for: control.id, text: label }), input, hintEl);
}

export function passwordInput(attrs = {}) {
  const input = h('input', { class: 'input', type: 'password', autocomplete: 'current-password', ...attrs });
  const toggle = h('button', { type: 'button', class: 'btn ghost sm toggle', text: 'Show', 'aria-label': 'Show password',
    onClick: () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      toggle.textContent = show ? 'Hide' : 'Show';
    } });
  const wrap = h('div', { class: 'input-wrap' }, input, toggle);
  wrap.input = input;
  return wrap;
}
