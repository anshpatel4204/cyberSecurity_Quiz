// auth.js: login, one-time registration with an email code, and password reset.
import { CONFIG } from '../config.js';
import { h, mount } from '../core/dom.js';
import { api } from '../core/api.js';
import { session } from '../core/session.js';
import { param, safeNext } from '../core/router.js';
import { busy, field, passwordInput, showMessage } from '../components/ui.js';

if (session.isLoggedIn) {
  window.location.replace(safeNext(param('next')));
  await new Promise(() => {}); // stop here while redirecting
}

const app = document.getElementById('app');
const state = { email: '', masked: '', purpose: 'register' };
let card;

function finishLogin(data) {
  session.save(data);
  window.location.replace(safeNext(param('next')));
}

function passwordScore(pw) {
  let s = 0;
  if (pw.length >= 8) s++;
  if (/[A-Za-z]/.test(pw) && /\d/.test(pw)) s++;
  if (pw.length >= 12) s++;
  if (/[^A-Za-z0-9]/.test(pw) && /[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  return pw ? Math.max(1, s) : 0;
}

function form(onSubmit, ...children) {
  return h('form', { novalidate: true, onSubmit: (e) => { e.preventDefault(); onSubmit(e.target); } }, children);
}

function loginView() {
  const msg = h('div');
  const email = h('input', { class: 'input', type: 'email', autocomplete: 'email', placeholder: 'you@gmail.com', required: true, value: state.email });
  const pw = passwordInput({ placeholder: 'Your password', required: true });
  const submit = h('button', { class: 'btn primary block lg', type: 'submit', text: 'Log in' });
  return [
    h('h2', { text: 'Welcome back' }),
    h('p', { class: 'lead', text: 'Log in with your email and password.' }),
    msg,
    form(() => busy(submit, async () => {
      showMessage(msg);
      try {
        finishLogin(await api('auth.login', { email: email.value, password: pw.input.value }, { auth: false }));
      } catch (err) { showMessage(msg, 'error', err.message); }
    }),
    field({ label: 'Email', id: 'login-email', input: email }),
    field({ label: 'Password', id: 'login-password', input: pw }),
    h('div', { class: 'row between', style: { marginBottom: '16px' } }, h('span'),
      h('button', { type: 'button', class: 'linklike small', text: 'Forgot password?', onClick: () => show('forgot') })),
    submit),
    h('div', { class: 'auth-switch' }, 'New here? ', h('button', { type: 'button', text: 'Create an account', onClick: () => show('register') }))
  ];
}

function registerView() {
  const msg = h('div');
  const name = h('input', { class: 'input', autocomplete: 'name', placeholder: 'e.g. Riya Shah', required: true });
  const email = h('input', { class: 'input', type: 'email', autocomplete: 'email', placeholder: 'you@gmail.com', required: true });
  const pw = passwordInput({ autocomplete: 'new-password', placeholder: 'At least 8 characters', required: true });
  const pw2 = passwordInput({ autocomplete: 'new-password', placeholder: 'Type it again', required: true });
  const meter = h('div', { class: 'pw-meter', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'));
  pw.input.addEventListener('input', () => { meter.dataset.score = passwordScore(pw.input.value); });
  const submit = h('button', { class: 'btn primary block lg', type: 'submit', text: 'Create account' });
  return [
    h('h2', { text: 'Create your account' }),
    h('p', { class: 'lead', text: 'You only do this once. We will email you a code to confirm your address.' }),
    msg,
    form(() => busy(submit, async () => {
      showMessage(msg);
      if (pw.input.value !== pw2.input.value) return showMessage(msg, 'error', 'The two passwords do not match.');
      try {
        const res = await api('auth.registerStart', { name: name.value, email: email.value, password: pw.input.value }, { auth: false });
        Object.assign(state, { email: email.value.trim(), masked: res.maskedEmail, purpose: 'register' });
        show('verify');
      } catch (err) { showMessage(msg, 'error', err.message); }
    }),
    field({ label: 'Full name', id: 'reg-name', input: name }),
    field({ label: 'Email', id: 'reg-email', input: email, hint: 'Gmail, Outlook/Hotmail, Yahoo or iCloud. Temporary emails are not accepted.' }),
    field({ label: 'Password', id: 'reg-password', input: pw, hint: 'At least 8 characters, with a letter and a number.' }),
    meter,
    h('div', { style: { height: '10px' } }),
    field({ label: 'Confirm password', id: 'reg-password2', input: pw2 }),
    submit),
    h('div', { class: 'auth-switch' }, 'Already registered? ', h('button', { type: 'button', text: 'Log in', onClick: () => show('login') }))
  ];
}

function codeInput() {
  const input = h('input', { class: 'input otp', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6, placeholder: '••••••', required: true });
  input.addEventListener('input', () => { input.value = input.value.replace(/\D/g, '').slice(0, 6); });
  return input;
}

function resendButton(msg) {
  const btn = h('button', { type: 'button', class: 'btn sm', text: 'Resend code' });
  let timer;
  const cooldown = (s) => {
    btn.disabled = true;
    clearInterval(timer);
    const tick = () => { btn.textContent = `Resend in ${s}s`; if (s-- <= 0) { clearInterval(timer); btn.disabled = false; btn.textContent = 'Resend code'; } };
    tick();
    timer = setInterval(tick, 1000);
  };
  btn.addEventListener('click', () => busy(btn, async () => {
    try {
      await api('auth.resendCode', { email: state.email, purpose: state.purpose }, { auth: false });
      showMessage(msg, 'success', 'A new code has been sent.');
    } catch (err) { showMessage(msg, 'error', err.message); }
  }).then(() => cooldown(30)));
  cooldown(30);
  return btn;
}

function verifyView() {
  const msg = h('div');
  const code = codeInput();
  const submit = h('button', { class: 'btn primary block lg', type: 'submit', text: 'Verify and create account' });
  setTimeout(() => code.focus(), 50);
  return [
    h('h2', { text: 'Check your email' }),
    h('p', { class: 'lead' }, 'We sent a 6-digit code to ', h('b', { text: state.masked }), '. It expires in 10 minutes. Check your spam folder if you do not see it.'),
    msg,
    form(() => busy(submit, async () => {
      showMessage(msg);
      try { finishLogin(await api('auth.registerVerify', { email: state.email, code: code.value }, { auth: false })); }
      catch (err) { showMessage(msg, 'error', err.message); }
    }),
    field({ label: 'Verification code', id: 'verify-code', input: code }),
    submit),
    h('div', { class: 'row between', style: { marginTop: '14px' } },
      resendButton(msg),
      h('button', { type: 'button', class: 'btn ghost sm', text: 'Change details', onClick: () => show('register') }))
  ];
}

function forgotView() {
  const msg = h('div');
  const email = h('input', { class: 'input', type: 'email', autocomplete: 'email', placeholder: 'you@gmail.com', required: true, value: state.email });
  const submit = h('button', { class: 'btn primary block lg', type: 'submit', text: 'Send reset code' });
  return [
    h('h2', { text: 'Reset your password' }),
    h('p', { class: 'lead', text: 'Enter the email you registered with. We will send you a code.' }),
    msg,
    form(() => busy(submit, async () => {
      showMessage(msg);
      try {
        const res = await api('auth.forgotStart', { email: email.value }, { auth: false });
        Object.assign(state, { email: email.value.trim(), masked: res.maskedEmail, purpose: 'reset' });
        show('reset');
      } catch (err) { showMessage(msg, 'error', err.message); }
    }),
    field({ label: 'Email', id: 'forgot-email', input: email }),
    submit),
    h('div', { class: 'auth-switch' }, h('button', { type: 'button', text: '← Back to log in', onClick: () => show('login') }))
  ];
}

function resetView() {
  const msg = h('div');
  const code = codeInput();
  const pw = passwordInput({ autocomplete: 'new-password', placeholder: 'At least 8 characters', required: true });
  const pw2 = passwordInput({ autocomplete: 'new-password', placeholder: 'Type it again', required: true });
  const submit = h('button', { class: 'btn primary block lg', type: 'submit', text: 'Set new password' });
  return [
    h('h2', { text: 'Set a new password' }),
    h('p', { class: 'lead' }, 'If an account exists for ', h('b', { text: state.masked }), ', we sent it a 6-digit code.'),
    msg,
    form(() => busy(submit, async () => {
      showMessage(msg);
      if (pw.input.value !== pw2.input.value) return showMessage(msg, 'error', 'The two passwords do not match.');
      try { finishLogin(await api('auth.forgotVerify', { email: state.email, code: code.value, password: pw.input.value }, { auth: false })); }
      catch (err) { showMessage(msg, 'error', err.message); }
    }),
    field({ label: 'Code from the email', id: 'reset-code', input: code }),
    field({ label: 'New password', id: 'reset-password', input: pw, hint: 'At least 8 characters, with a letter and a number.' }),
    field({ label: 'Confirm new password', id: 'reset-password2', input: pw2 }),
    submit),
    h('div', { class: 'row between', style: { marginTop: '14px' } },
      resendButton(msg),
      h('button', { type: 'button', class: 'btn ghost sm', text: 'Back to log in', onClick: () => show('login') }))
  ];
}

const VIEWS = { login: loginView, register: registerView, verify: verifyView, forgot: forgotView, reset: resetView };

function show(view) {
  mount(card, VIEWS[view]());
  card.querySelector('input')?.focus();
}

function render() {
  document.title = CONFIG.APP_NAME;
  card = h('div', { class: 'auth-card' });
  mount(app, h('div', { class: 'auth' },
    h('section', { class: 'auth-hero' },
      h('div', { class: 'brand' }, h('img', { src: 'assets/img/logo-white.svg', alt: '' }),
        h('span', null, CONFIG.APP_NAME, h('small', { text: 'MCA Semester 3' }))),
      h('div', null,
        h('h1', { text: 'Practise smarter for your MCA cyber exams.' }),
        h('p', { text: CONFIG.APP_TAGLINE }),
        h('ul', null,
          h('li', { text: 'Unit-wise MCQ tests from your slides, with an explanation for every answer' }),
          h('li', { text: 'Full mock tests that feel like the real paper' }),
          h('li', { text: 'Track scores per subject and find your weakest unit' }),
          h('li', { text: 'Register once. Log in with your password after that.' }))),
      h('p', { class: 'fine', text: 'An unofficial practice portal made for MCA classmates.' })),
    h('section', { class: 'auth-panel' }, card)));
  show(param('view') === 'register' ? 'register' : 'login');
}

render();
