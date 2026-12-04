// admin.js: admin panel: overview, students, attempts (with Excel export), question analysis and announcements.
import { h, mount } from '../core/dom.js';
import { api } from '../core/api.js';
import { url, param } from '../core/router.js';
import { pct, date, dateTime, duration, ago } from '../core/format.js';
import { shell, pageHead, requireAdmin } from '../components/layout.js';
import { loadingPage, errorState, dialog, confirmDialog, toast, busy } from '../components/ui.js';
import { stat, barRow, columns, dataTable, percentBadge } from '../components/widgets.js';
import { downloadCsv } from '../utils/csv.js';

await requireAdmin();
const main = shell({ active: 'admin', title: 'Admin' });
const TABS = [['overview', 'Overview'], ['students', 'Students'], ['attempts', 'Attempts'], ['questions', 'Questions'], ['announce', 'Announcements']];
const cache = {};
let tab = TABS.some(([k]) => k === param('tab')) ? param('tab') : 'overview';

const tabBar = h('div', { class: 'tabs', role: 'tablist' });
const body = h('div');

function statusBadge(s) { return h('span', { class: `badge ${s === 'active' ? 'ok' : 'bad'}`, text: s }); }
function subjectBadge(code) { return h('span', { class: 'badge brand', text: code }); }
function unitText(units) { return units.map((u) => `U${u.unit} ${u.correct}/${u.total}`).join(' · '); }

/** <select> of tests grouped by subject. */
function testSelect(perTest, { includeAll = false, subject = '' } = {}) {
  const groups = {};
  perTest.filter((t) => !subject || t.subjectId === subject).forEach((t) => { (groups[t.subjectCode] = groups[t.subjectCode] || []).push(t); });
  return h('select', { class: 'input', style: { maxWidth: '300px' }, 'aria-label': 'Test' },
    includeAll ? h('option', { value: '', text: 'All tests' }) : null,
    Object.entries(groups).map(([code, tests]) => h('optgroup', { label: code }, tests.map((t) => h('option', { value: t.testId, text: t.title })))));
}

async function fetchOnce(key, action, payload) {
  if (!cache[key]) cache[key] = await api(action, payload);
  return cache[key];
}

/* ---------- overview ---------- */
async function overview() {
  const d = await fetchOnce('overview', 'admin.overview');
  const t = d.totals;
  return [
    h('div', { class: 'grid cols-4' },
      stat('Students', String(t.students), `${t.activeLast7Days} active in last 7 days`),
      stat('Attempts', String(t.attempts), `${t.attemptsToday} today`),
      stat('Average score', pct(t.avgPercent), 'across all attempts'),
      stat('Blocked', String(t.blocked), 'accounts')),
    h('div', { class: 'grid cols-2', style: { marginTop: '16px', alignItems: 'start' } },
      h('section', { class: 'card' }, h('h3', { text: 'Attempts per day (last 14 days)' }),
        columns(d.daily.map((x) => ({ label: new Date(x.date).getDate(), value: x.attempts })))),
      h('section', { class: 'card' }, h('h3', { text: 'Subjects' }),
        dataTable({ rows: d.subjects, columns: [
          { key: 'code', label: 'Subject', render: (r) => h('span', { class: 'row', title: r.name }, subjectBadge(r.code),
            r.status === 'live' ? null : h('span', { class: 'badge warn', text: 'soon' })) },
          { key: 'attempts', label: 'Attempts', num: true },
          { key: 'avgPercent', label: 'Average', num: true, render: (r) => (r.avgPercent === null ? '—' : percentBadge(r.avgPercent)) },
          { key: 'studyReads', label: 'Book', num: true, render: (r) => String(r.studyReads || 0) },
          { key: 'studyDownloads', label: 'PDF', num: true, render: (r) => String(r.studyDownloads || 0) }
        ] }),
        h('p', { class: 'muted small', style: { margin: '10px 0 0' }, text: 'Book = MCQ Book opened online · PDF = MCQ Book PDF downloads.' }))),
    h('h3', { style: { marginTop: '22px' }, text: 'Class average by unit' }),
    h('div', { class: 'grid cols-2', style: { alignItems: 'start' } },
      d.subjects.filter((x) => x.status === 'live').map((x) => h('section', { class: 'card' },
        h('div', { class: 'row', style: { marginBottom: '6px' } }, subjectBadge(x.code), h('b', { text: x.name })),
        x.units.length ? x.units.map((u) => barRow(`Unit ${u.unit} · ${u.name}`, pct(u.percent), u.percent))
          : h('p', { class: 'muted', text: 'No attempts yet.' })))),
    h('h3', { style: { marginTop: '22px' }, text: 'Tests' }),
    dataTable({
      rows: d.perTest,
      columns: [
        { key: 'subjectCode', label: 'Subject', render: (r) => subjectBadge(r.subjectCode) },
        { key: 'title', label: 'Test' },
        { key: 'students', label: 'Students', num: true },
        { key: 'attempts', label: 'Attempts', num: true },
        { key: 'avgPercent', label: 'Average', num: true, render: (r) => (r.avgPercent === null ? '—' : percentBadge(r.avgPercent)) },
        { key: 'bestPercent', label: 'Best', num: true, render: (r) => pct(r.bestPercent) }
      ] }),
    h('div', { class: 'row between', style: { marginTop: '22px' } }, h('h3', { text: 'Latest attempts' }),
      h('a', { class: 'btn sm', href: d.sheetUrl, target: '_blank', rel: 'noopener', text: 'Open Google Sheet ↗' })),
    dataTable({
      rows: d.recent, empty: 'No attempts yet.',
      onRowClick: (r) => window.open(url('result', { id: r.id }), '_blank'),
      columns: [
        { key: 'submittedAt', label: 'When', render: (r) => ago(r.submittedAt) },
        { key: 'name', label: 'Student' },
        { key: 'subjectCode', label: 'Subject', render: (r) => subjectBadge(r.subjectCode) },
        { key: 'testTitle', label: 'Test' },
        { key: 'percent', label: 'Score', num: true, render: (r) => h('span', null, `${r.score}/${r.total} `, percentBadge(r.percent)) }
      ] })
  ];
}

/* ---------- students ---------- */
async function openStudent(row) {
  const content = h('div', null, loadingPage());
  const p = dialog({ title: row.name, body: content, wide: true, actions: [{ label: 'Close', value: null }] });
  try {
    const d = await api('admin.student', { userId: row.id });
    const s = d.student;
    const toggle = h('button', { class: `btn sm ${s.status === 'active' ? 'danger' : ''}`, text: s.status === 'active' ? 'Block account' : 'Unblock account' });
    toggle.addEventListener('click', async () => {
      const blocking = s.status === 'active';
      if (blocking && !(await confirmDialog('Block this student?', `${s.name} will be logged out and cannot log in until unblocked.`, 'Block', { danger: true }))) return;
      await busy(toggle, async () => {
        try {
          const res = await api('admin.setStatus', { userId: s.id, status: blocking ? 'blocked' : 'active' });
          Object.assign(s, res.student);
          delete cache.students; delete cache.overview;
          toast(blocking ? 'Student blocked' : 'Student unblocked', 'success');
          document.querySelector('.modal-back')?.remove();
          render();
        } catch (err) { toast(err.message, 'error'); }
      });
    });
    mount(content,
      h('div', { class: 'row small', style: { marginBottom: '12px' } }, h('span', { class: 'muted', text: s.email }), statusBadge(s.status),
        h('span', { class: 'muted', text: `Joined ${date(s.createdAt)} · Last login ${ago(s.lastLoginAt)}` }), h('span', { class: 'spacer' }),
        s.role === 'admin' ? h('span', { class: 'badge brand', text: 'Admin' }) : toggle),
      h('div', { class: 'grid cols-3', style: { marginBottom: '12px' } },
        stat('Attempts', String(d.stats.totalAttempts)), stat('Average', pct(d.stats.avgPercent)),
        stat('Weakest unit', d.stats.weakest ? `${d.stats.weakest.subjectCode} · Unit ${d.stats.weakest.unit}` : '—')),
      d.stats.subjects.map((x) => h('div', { class: 'card', style: { marginBottom: '12px' } },
        h('div', { class: 'row', style: { marginBottom: '4px' } }, subjectBadge(x.code), h('b', { text: x.name })),
        x.units.map((u) => barRow(`Unit ${u.unit} · ${u.name}`, pct(u.percent), u.percent)))),
      dataTable({
        rows: d.attempts, empty: 'This student has not taken any tests.',
        onRowClick: (r) => window.open(url('result', { id: r.id }), '_blank'),
        columns: [
          { key: 'submittedAt', label: 'Date', render: (r) => dateTime(r.submittedAt) },
          { key: 'subjectCode', label: 'Subject', render: (r) => subjectBadge(r.subjectCode) },
          { key: 'testTitle', label: 'Test' },
          { key: 'percent', label: 'Score', num: true, render: (r) => h('span', null, `${r.score}/${r.total} `, percentBadge(r.percent)) },
          { key: 'timeTakenSec', label: 'Time', num: true, render: (r) => duration(r.timeTakenSec) }
        ] }));
  } catch (err) { mount(content, errorState(err)); }
  return p;
}

async function students() {
  const { students: all } = await fetchOnce('students', 'admin.students');
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search name or email…', style: { maxWidth: '320px' } });
  const status = h('select', { class: 'input', style: { maxWidth: '180px' } },
    h('option', { value: '', text: 'All statuses' }), h('option', { value: 'active', text: 'Active' }), h('option', { value: 'blocked', text: 'Blocked' }));
  const table = dataTable({
    rows: all, empty: 'No students have registered yet.', onRowClick: openStudent, initialSort: { key: 'createdAt', dir: 'desc' },
    columns: [
      { key: 'name', label: 'Name' },
      { key: 'email', label: 'Email' },
      { key: 'createdAt', label: 'Joined', render: (r) => date(r.createdAt) },
      { key: 'lastLoginAt', label: 'Last login', render: (r) => ago(r.lastLoginAt) },
      { key: 'attempts', label: 'Attempts', num: true },
      { key: 'avgPercent', label: 'Average', num: true, render: (r) => (r.avgPercent === null ? '—' : percentBadge(r.avgPercent)) },
      { key: 'bestPercent', label: 'Best', num: true, render: (r) => pct(r.bestPercent) },
      { key: 'emailUpdates', label: 'Emails', render: (r) => h('span', { class: `badge ${r.emailUpdates ? 'ok' : ''}`, text: r.emailUpdates ? 'On' : 'Off' }) },
      { key: 'status', label: 'Status', render: (r) => statusBadge(r.status) }
    ] });
  const count = h('span', { class: 'muted small' });
  const apply = () => {
    const q = search.value.trim().toLowerCase();
    const rows = all.filter((s) => (!q || `${s.name} ${s.email}`.toLowerCase().includes(q)) && (!status.value || s.status === status.value));
    count.textContent = `${rows.length} of ${all.length}`;
    table.update(rows);
  };
  search.addEventListener('input', apply);
  status.addEventListener('change', apply);
  apply();
  return [
    h('div', { class: 'row', style: { marginBottom: '12px' } }, search, status, count, h('span', { class: 'spacer' }),
      h('button', { class: 'btn sm', text: 'Export to Excel (CSV)', onClick: () => downloadCsv(`students-${new Date().toISOString().slice(0, 10)}.csv`,
        ['Name', 'Email', 'Joined', 'Last login', 'Attempts', 'Average %', 'Best %', 'Email updates', 'Status'],
        all.map((s) => [s.name, s.email, date(s.createdAt), dateTime(s.lastLoginAt), s.attempts, s.avgPercent ?? '', s.bestPercent ?? '',
          s.emailUpdates ? 'On' : 'Off', s.status])) })),
    table
  ];
}

/* ---------- attempts ---------- */
async function attempts() {
  const [{ attempts: all }, ov] = await Promise.all([fetchOnce('attempts', 'admin.attempts'), fetchOnce('overview', 'admin.overview')]);
  const subject = h('select', { class: 'input', style: { maxWidth: '200px' }, 'aria-label': 'Subject' },
    h('option', { value: '', text: 'All subjects' }), ov.subjects.map((x) => h('option', { value: x.id, text: `${x.code} · ${x.name}` })));
  let test = testSelect(ov.perTest, { includeAll: true });
  subject.addEventListener('change', () => {
    const next = testSelect(ov.perTest, { includeAll: true, subject: subject.value });
    test.replaceWith(next); test = next; test.addEventListener('change', apply); apply();
  });
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search student…', style: { maxWidth: '240px' } });
  const from = h('input', { class: 'input', type: 'date', style: { maxWidth: '170px' }, 'aria-label': 'From date' });
  const to = h('input', { class: 'input', type: 'date', style: { maxWidth: '170px' }, 'aria-label': 'To date' });
  const count = h('span', { class: 'muted small' });
  let shown = all;
  const table = dataTable({
    rows: all, empty: 'No attempts match these filters.', initialSort: { key: 'submittedAt', dir: 'desc' },
    onRowClick: (r) => window.open(url('result', { id: r.id }), '_blank'),
    columns: [
      { key: 'submittedAt', label: 'Submitted', render: (r) => dateTime(r.submittedAt) },
      { key: 'name', label: 'Student' },
      { key: 'email', label: 'Email' },
      { key: 'subjectCode', label: 'Subject', render: (r) => subjectBadge(r.subjectCode) },
      { key: 'testTitle', label: 'Test' },
      { key: 'attemptNo', label: '#', num: true },
      { key: 'score', label: 'Score', num: true, render: (r) => `${r.score}/${r.total}` },
      { key: 'percent', label: '%', num: true, render: (r) => percentBadge(r.percent) },
      { key: 'timeTakenSec', label: 'Time', num: true, render: (r) => duration(r.timeTakenSec) },
      { key: 'status', label: 'Status', render: (r) => h('span', { class: `badge ${r.status === 'late' ? 'warn' : 'ok'}`, text: r.status }) }
    ] });
  const apply = () => {
    const q = search.value.trim().toLowerCase();
    const f = from.value ? new Date(`${from.value}T00:00:00`).getTime() : -Infinity;
    const t = to.value ? new Date(`${to.value}T23:59:59`).getTime() : Infinity;
    shown = all.filter((a) => {
      const when = new Date(a.submittedAt).getTime();
      return (!subject.value || a.subjectId === subject.value) && (!test.value || a.testId === test.value) && (!q || `${a.name} ${a.email}`.toLowerCase().includes(q)) && when >= f && when <= t;
    });
    count.textContent = `${shown.length} attempt${shown.length === 1 ? '' : 's'}`;
    table.update(shown);
  };
  [test, from, to].forEach((el) => el.addEventListener('change', apply));
  search.addEventListener('input', apply);
  apply();
  const exportBtn = h('button', { class: 'btn primary sm', text: 'Export to Excel (CSV)', onClick: () => {
    downloadCsv(`attempts-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Submitted', 'Student', 'Email', 'Subject', 'Section', 'Test', 'Attempt #', 'Score', 'Total', 'Percent', 'Unit scores', 'Time (min)', 'Status'],
      shown.map((a) => [dateTime(a.submittedAt), a.name, a.email, a.subjectCode, a.section, a.testTitle, a.attemptNo, a.score, a.total,
        a.percent, unitText(a.units), Math.round(a.timeTakenSec / 6) / 10, a.status]));
    toast(`Exported ${shown.length} rows`, 'success');
  } });
  return [h('div', { class: 'row', style: { marginBottom: '12px' } }, subject, test, search, from, to, count, h('span', { class: 'spacer' }), exportBtn), table];
}

/* ---------- questions ---------- */
async function questions() {
  const ov = await fetchOnce('overview', 'admin.overview');
  const select = testSelect(ov.perTest);
  const holder = h('div');
  async function show() {
    mount(holder, loadingPage());
    try {
      const d = await fetchOnce(`q:${select.value}`, 'admin.questions', { testId: select.value });
      mount(holder, dataTable({
        rows: d.questions, initialSort: { key: 'correctPercent', dir: 'asc' },
        onRowClick: (q) => dialog({ title: `Question ${q.no} · Unit ${q.unit}`, actions: [{ label: 'Close', value: null }],
          body: h('div', null, h('p', { text: q.q }), ['a', 'b', 'c', 'd'].map((k) => h('div', { class: `review-opt${k === q.a ? ' correct' : ''}` },
            h('b', { text: `${k.toUpperCase()}.` }), h('span', { text: q.o[k] }), h('span', { class: 'tag', text: `${q.picks[k]} picked` })))) }),
        columns: [
          { key: 'no', label: 'Q', num: true },
          { key: 'unit', label: 'Unit', num: true },
          { key: 'q', label: 'Question', render: (r) => (r.q.length > 90 ? `${r.q.slice(0, 90)}…` : r.q) },
          { key: 'a', label: 'Answer', render: (r) => r.a.toUpperCase() },
          { key: 'seen', label: 'Seen', num: true },
          { key: 'correctPercent', label: 'Correct', num: true, sort: (r) => (r.correctPercent === null ? 101 : r.correctPercent),
            render: (r) => (r.correctPercent === null ? '—' : percentBadge(r.correctPercent)) },
          { key: 'picks', label: 'A / B / C / D', sortable: false, render: (r) => h('span', { class: 'picks', text: `${r.picks.a} / ${r.picks.b} / ${r.picks.c} / ${r.picks.d}` }) }
        ] }));
    } catch (err) { mount(holder, errorState(err, show)); }
  }
  select.addEventListener('change', show);
  show();
  return [h('div', { class: 'row', style: { marginBottom: '12px' } }, select,
    h('span', { class: 'muted small', text: 'Sorted hardest first. Click a question to see which options students picked.' })), holder];
}

/* ---------- announcements ---------- */
const ANN_STATUS = { sending: ['warn', 'Sending'], done: ['ok', 'Done'], cancelled: ['', 'Cancelled'] };

async function announcements() {
  const d = await fetchOnce('announce', 'admin.announcements');
  const n = d.audience.recipients;
  const today = Math.min(n, d.quota.available);
  const refresh = () => { delete cache.announce; render(); };

  // what to announce: one ready-made email per live subject, or a general message
  const choices = [...d.drafts.map((x) => ({ ...x, label: `${x.isNew ? 'New subject' : 'Subject'}: ${x.subjectCode} · ${x.subjectName}${x.announced ? ' (already announced)' : ''}` })),
    { topic: '', title: '', message: '', label: 'General message' }];
  const first = choices.find((x) => x.isNew && !x.announced) || choices.find((x) => x.topic && !x.announced) || choices.at(-1);
  const pick = h('select', { class: 'input', id: 'ann-topic' },
    choices.map((x) => h('option', { value: x.topic, text: x.label, disabled: x.announced, selected: x === first })));
  const title = h('input', { class: 'input', id: 'ann-title', maxlength: d.limits.titleMax, value: first.title });
  const message = h('textarea', { class: 'input', id: 'ann-message', maxlength: d.limits.messageMax });
  message.value = first.message;
  const counter = h('div', { class: 'counter' });
  const updateCounter = () => { counter.textContent = `${message.value.length} / ${d.limits.messageMax}`; };
  message.addEventListener('input', updateCounter);
  updateCounter();
  pick.addEventListener('change', () => {
    const c = choices.find((x) => x.topic === pick.value);
    title.value = c.title; message.value = c.message; updateCounter();
  });

  const testBtn = h('button', { class: 'btn', type: 'button', text: 'Send a test to me' });
  testBtn.addEventListener('click', () => busy(testBtn, async () => {
    try {
      const res = await api('admin.announceTest', { title: title.value, message: message.value });
      toast(`Test email sent to ${res.to}`, 'success');
    } catch (err) { toast(err.message, 'error'); }
  }));

  const sendBtn = h('button', { class: 'btn primary', type: 'button', text: `Send to ${n} student${n === 1 ? '' : 's'}`, disabled: d.sending || !n });
  sendBtn.addEventListener('click', async () => {
    const later = n - today;
    const when = later > 0
      ? `About ${today} go out today and the remaining ${later} continue automatically when the daily email limit resets (about 24 hours).`
      : 'They go out in the background over the next few minutes.';
    const okToSend = await confirmDialog('Send this announcement?',
      `"${title.value.trim()}" will be emailed to ${n} student${n === 1 ? '' : 's'}. ${when} You can cancel emails that have not gone out yet.`, 'Send');
    if (!okToSend) return;
    await busy(sendBtn, async () => {
      try {
        const res = await api('admin.announce', { topic: pick.value, title: title.value, message: message.value });
        toast(`Announcement queued for ${res.announcement.recipients} students`, 'success');
        refresh();
      } catch (err) { toast(err.message, 'error'); }
    });
  });

  function cancelButton(a) {
    const b = h('button', { class: 'btn sm danger', type: 'button', text: 'Cancel the rest' });
    b.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (!(await confirmDialog('Cancel this announcement?', `${a.waiting} email${a.waiting === 1 ? '' : 's'} not sent yet will be cancelled. Emails already sent stay sent.`, 'Cancel emails', { danger: true }))) return;
      await busy(b, async () => {
        try {
          const res = await api('admin.announceCancel', { id: a.id });
          toast(`${res.cancelled} email${res.cancelled === 1 ? '' : 's'} cancelled`, 'success');
          refresh();
        } catch (err) { toast(err.message, 'error'); }
      });
    });
    return b;
  }

  return [
    h('div', { class: 'grid cols-4' },
      stat('Will receive', String(n), 'students with email updates on'),
      stat('Turned off', String(d.audience.optedOut), 'chose no announcement emails'),
      stat('Emails left today', String(d.quota.remaining), `${d.quota.reserve} always kept for sign-up codes`),
      stat('Can send today', String(d.quota.available), 'the rest continue automatically')),
    h('div', { class: 'grid cols-2', style: { marginTop: '16px', alignItems: 'start' } },
      h('section', { class: 'card pad-lg' },
        h('h3', { text: 'New announcement' }),
        d.sending ? h('div', { class: 'alert warn', text: 'An announcement is still being sent. Wait until it finishes or cancel it below before sending another.' }) : null,
        n ? null : h('div', { class: 'alert info', text: 'No students have email updates turned on yet.' }),
        h('div', { class: 'field' }, h('label', { for: 'ann-topic', text: 'What are you announcing?' }), pick),
        h('div', { class: 'field' }, h('label', { for: 'ann-title', text: 'Email subject line' }), title),
        h('div', { class: 'field' }, h('label', { for: 'ann-message', text: 'Message' }), message,
          h('div', { class: 'hint', text: 'Each email starts with "Hi <first name>," and ends with an "Open the portal" button and a line telling students how to turn these emails off.' })),
        counter,
        h('div', { class: 'row' }, testBtn, h('span', { class: 'spacer' }), sendBtn)),
      h('section', { class: 'card' },
        h('h3', { text: 'How sending works' }),
        h('ul', { class: 'small muted', style: { paddingLeft: '18px', margin: 0, lineHeight: 1.7 } },
          h('li', { text: 'Send yourself a test first to check how the email looks.' }),
          h('li', { text: `Emails go out in the background every ${d.runEveryMinutes} minutes, so you can close this page.` }),
          h('li', { text: `Your Gmail can send to 100 people a day from the portal. ${d.quota.reserve} are kept for sign-up and password-reset codes; the rest continue the next day.` }),
          h('li', { text: 'Each student gets an announcement once. Students who turned emails off, or are blocked, are skipped.' }),
          h('li', { text: 'Each subject can be announced once. General messages can be sent any time.' }),
          h('li', { text: 'Every email is recorded in the Announcements and Outbox sheets.' })))),
    h('div', { class: 'row between', style: { marginTop: '22px' } }, h('h3', { text: 'Sent announcements' }),
      h('button', { class: 'btn sm', type: 'button', text: '↻ Update progress', onClick: refresh })),
    dataTable({
      rows: d.announcements, empty: 'No announcements yet.',
      columns: [
        { key: 'createdAt', label: 'Created', render: (r) => dateTime(r.createdAt) },
        { key: 'title', label: 'Subject line' },
        { key: 'status', label: 'Status', render: (r) => { const [cls, text] = ANN_STATUS[r.status] || ['', r.status]; return h('span', { class: `badge ${cls}`, text }); } },
        { key: 'sent', label: 'Sent', num: true, render: (r) => `${r.sent} / ${r.recipients}` },
        { key: 'waiting', label: 'Waiting', num: true },
        { key: 'skipped', label: 'Skipped', num: true },
        { key: 'failed', label: 'Failed', num: true },
        { key: 'id', label: '', sortable: false, render: (r) => (r.status === 'sending' ? cancelButton(r) : '') }
      ] })
  ];
}

const VIEWS = { overview, students, attempts, questions, announce: announcements };

async function render() {
  mount(tabBar, TABS.map(([k, label]) => h('button', { role: 'tab', class: k === tab ? 'active' : '', 'aria-selected': String(k === tab), text: label,
    onClick: () => { tab = k; history.replaceState(null, '', url('admin', { tab: k })); render(); } })));
  mount(body, loadingPage());
  try { mount(body, await VIEWS[tab]()); } catch (err) { mount(body, errorState(err, render)); }
}

mount(main,
  pageHead({ title: 'Admin panel', subtitle: 'Students, results and question analysis.',
    actions: [h('button', { class: 'btn sm', text: '↻ Refresh', onClick: () => { Object.keys(cache).forEach((k) => delete cache[k]); render(); } })] }),
  tabBar, body);
render();
