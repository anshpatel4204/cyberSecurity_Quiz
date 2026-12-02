// admin.js: admin panel: overview, students, attempts (with Excel export) and question analysis.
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
const TABS = [['overview', 'Overview'], ['students', 'Students'], ['attempts', 'Attempts'], ['questions', 'Questions']];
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
          { key: 'avgPercent', label: 'Average', num: true, render: (r) => (r.avgPercent === null ? '—' : percentBadge(r.avgPercent)) }
        ] }))),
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
        ['Name', 'Email', 'Joined', 'Last login', 'Attempts', 'Average %', 'Best %', 'Status'],
        all.map((s) => [s.name, s.email, date(s.createdAt), dateTime(s.lastLoginAt), s.attempts, s.avgPercent ?? '', s.bestPercent ?? '', s.status])) })),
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

const VIEWS = { overview, students, attempts, questions };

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
