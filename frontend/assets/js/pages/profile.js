// profile.js: account details, edit name, email updates, change password, statistics and full history.
import { h, mount, initials } from '../core/dom.js';
import { api } from '../core/api.js';
import { session } from '../core/session.js';
import { url } from '../core/router.js';
import { pct, date, dateTime, duration } from '../core/format.js';
import { shell, pageHead, requireUser } from '../components/layout.js';
import { loadingPage, errorState, busy, field, passwordInput, showMessage, toast } from '../components/ui.js';
import { stat, barRow, dataTable, percentBadge } from '../components/widgets.js';

await requireUser();
const main = shell({ active: 'profile', title: 'Profile' });

function accountCard(user) {
  const msg = h('div');
  const name = h('input', { class: 'input', value: user.name, autocomplete: 'name' });
  const save = h('button', { class: 'btn primary', type: 'submit', text: 'Save name' });
  const heading = h('h2', { text: user.name });
  const avatar = h('div', { class: 'avatar lg', text: initials(user.name) });
  return h('section', { class: 'card pad-lg' },
    h('div', { class: 'row', style: { gap: '16px', marginBottom: '18px' } },
      avatar,
      h('div', null, heading,
        h('div', { class: 'row small' }, h('span', { class: 'muted', text: user.email }), h('span', { class: 'badge ok', text: '✓ Verified' }),
          user.role === 'admin' ? h('span', { class: 'badge brand', text: 'Admin' }) : null))),
    h('div', { class: 'grid cols-2 small muted', style: { marginBottom: '18px' } },
      h('div', null, 'Member since', h('div', { style: { color: 'var(--ink)', fontWeight: '600' }, text: date(user.createdAt) })),
      h('div', null, 'Last login', h('div', { style: { color: 'var(--ink)', fontWeight: '600' }, text: dateTime(user.lastLoginAt) }))),
    msg,
    h('form', { novalidate: true, onSubmit: (e) => {
      e.preventDefault();
      busy(save, async () => {
        try {
          const res = await api('user.updateProfile', { name: name.value });
          session.updateUser(res.user);
          heading.textContent = res.user.name;
          avatar.textContent = initials(res.user.name);
          showMessage(msg, 'success', 'Name updated.');
        } catch (err) { showMessage(msg, 'error', err.message); }
      });
    } }, field({ label: 'Full name', id: 'profile-name', input: name }), save));
}

function emailCard(user) {
  const msg = h('div');
  const box = h('input', { type: 'checkbox', id: 'email-updates', checked: user.emailUpdates !== false });
  box.addEventListener('change', async () => {
    box.disabled = true;
    showMessage(msg);
    try {
      const res = await api('user.updatePreferences', { emailUpdates: box.checked });
      session.updateUser(res.user);
      toast(res.user.emailUpdates ? 'Email updates turned on' : 'Email updates turned off', 'success');
    } catch (err) {
      box.checked = !box.checked;
      showMessage(msg, 'error', err.message);
    } finally { box.disabled = false; }
  });
  return h('section', { class: 'card pad-lg' },
    h('h2', { text: 'Email updates' }), msg,
    h('label', { class: 'switch', for: 'email-updates' }, box,
      h('span', null, h('b', { text: 'Email me when new subjects are added' }),
        h('span', { class: 'hint', text: 'We only email you when a new subject or test goes live. Sign-up and password-reset codes are always sent.' }))));
}

function passwordCard() {
  const msg = h('div');
  const current = passwordInput({ autocomplete: 'current-password' });
  const next = passwordInput({ autocomplete: 'new-password' });
  const confirm = passwordInput({ autocomplete: 'new-password' });
  const submit = h('button', { class: 'btn primary', type: 'submit', text: 'Change password' });
  const form = h('form', { novalidate: true, onSubmit: (e) => {
    e.preventDefault();
    busy(submit, async () => {
      showMessage(msg);
      if (next.input.value !== confirm.input.value) return showMessage(msg, 'error', 'The two new passwords do not match.');
      try {
        const res = await api('user.changePassword', { currentPassword: current.input.value, newPassword: next.input.value });
        session.save(res);
        form.reset();
        showMessage(msg, 'success', 'Password changed. Other devices have been logged out.');
        toast('Password changed', 'success');
      } catch (err) { showMessage(msg, 'error', err.message); }
    });
  } },
  field({ label: 'Current password', id: 'pw-current', input: current }),
  field({ label: 'New password', id: 'pw-new', input: next, hint: 'At least 8 characters, with a letter and a number.' }),
  field({ label: 'Confirm new password', id: 'pw-confirm', input: confirm }),
  submit);
  return h('section', { class: 'card pad-lg' }, h('h2', { text: 'Change password' }), msg, form);
}

function subjectProgress(s) {
  return h('section', { class: 'subject-progress' },
    h('div', { class: 'row', style: { margin: '18px 0 10px' } }, h('span', { class: 'badge brand', text: s.code }), h('h3', { style: { margin: 0 }, text: s.name }),
      h('span', { class: 'muted small', text: `${s.attempts} attempt${s.attempts === 1 ? '' : 's'} · average ${pct(s.avgPercent)}` })),
    h('div', { class: 'grid cols-2', style: { alignItems: 'start' } },
      h('div', { class: 'card' }, h('h3', { text: 'Unit strength' }),
        s.units.map((u) => barRow(`Unit ${u.unit} · ${u.name}`, `${u.correct}/${u.total} · ${pct(u.percent)}`, u.percent))),
      dataTable({
        rows: s.tests,
        columns: [
          { key: 'title', label: 'Test' },
          { key: 'attempts', label: 'Tries', num: true },
          { key: 'bestPercent', label: 'Best', num: true, render: (r) => percentBadge(r.bestPercent) },
          { key: 'avgPercent', label: 'Avg', num: true, render: (r) => pct(r.avgPercent) }
        ] })));
}

async function load() {
  mount(main, loadingPage());
  try {
    const { user, stats, recent } = await api('user.me');
    session.updateUser(user);
    mount(main,
      pageHead({ title: 'Your profile', subtitle: 'Account details, progress and test history.' }),
      h('div', { class: 'grid cols-2', style: { alignItems: 'start' } },
        h('div', { class: 'stack' }, accountCard(user), emailCard(user)), passwordCard()),
      h('h2', { style: { marginTop: '28px' }, text: 'Progress' }),
      h('div', { class: 'grid cols-4', style: { margin: '10px 0 16px' } },
        stat('Tests taken', String(stats.totalAttempts)),
        stat('Average', pct(stats.avgPercent)),
        stat('Best', pct(stats.bestPercent)),
        stat('Weakest unit', stats.weakest ? `${stats.weakest.subjectCode} · Unit ${stats.weakest.unit}` : '—',
          stats.weakest ? `${stats.weakest.name} · ${pct(stats.weakest.percent)}` : '')),
      stats.subjects.length ? stats.subjects.map(subjectProgress)
        : h('div', { class: 'card empty-state' }, h('h3', { text: 'No tests taken yet' }),
          h('p', { text: 'Your unit-wise strength appears here after your first test.' }),
          h('a', { class: 'btn primary', href: url('dashboard'), text: 'Go to dashboard' })),
      h('h2', { style: { marginTop: '28px' }, text: 'Test history' }),
      dataTable({
        rows: recent, empty: 'No attempts yet.', initialSort: { key: 'submittedAt', dir: 'desc' },
        onRowClick: (r) => { window.location.href = url('result', { id: r.id }); },
        columns: [
          { key: 'submittedAt', label: 'Date', render: (r) => dateTime(r.submittedAt) },
          { key: 'subjectCode', label: 'Subject', render: (r) => h('span', { class: 'badge brand', text: r.subjectCode }) },
          { key: 'testTitle', label: 'Test' },
          { key: 'attemptNo', label: '#', num: true },
          { key: 'score', label: 'Score', num: true, render: (r) => `${r.score}/${r.total}` },
          { key: 'percent', label: '%', num: true, render: (r) => percentBadge(r.percent) },
          { key: 'timeTakenSec', label: 'Time', num: true, render: (r) => duration(r.timeTakenSec) },
          { key: 'status', label: 'Status', render: (r) => h('span', { class: `badge ${r.status === 'late' ? 'warn' : 'ok'}`, text: r.status }) }
        ] }),
      h('p', { class: 'small muted', style: { marginTop: '8px' }, text: 'Click a row to review that attempt.' }));
  } catch (err) {
    mount(main, errorState(err, load));
  }
}

load();
