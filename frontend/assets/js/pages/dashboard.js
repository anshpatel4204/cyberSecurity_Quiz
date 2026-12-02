// dashboard.js: greeting, quick stats, subjects and recent attempts.
import { h, mount } from '../core/dom.js';
import { api } from '../core/api.js';
import { url } from '../core/router.js';
import { pct, ago, duration } from '../core/format.js';
import { shell, pageHead, requireUser } from '../components/layout.js';
import { loadingPage, errorState } from '../components/ui.js';
import { stat, bar, percentBadge, dataTable } from '../components/widgets.js';

const user = await requireUser();
const main = shell({ active: 'dashboard', title: 'Dashboard' });

function subjectCard(s) {
  const tests = s.sections.flatMap((sec) => sec.tests);
  if (s.status !== 'live') {
    return h('div', { class: 'card subject-card soon', 'aria-disabled': 'true' },
      h('div', { class: 'subject-icon', text: s.code }),
      h('div', null, h('h2', { text: s.name }), h('p', { class: 'muted small', text: s.description })),
      h('span', { class: 'badge warn', text: 'Coming soon' }));
  }
  const done = tests.filter((t) => t.attempts > 0).length;
  return h('a', { class: 'card link subject-card', href: url('subject', { id: s.id }) },
    h('div', { class: 'subject-icon', text: s.code }),
    h('div', null,
      h('h2', { text: s.name }),
      h('p', { class: 'muted small', text: `${s.description} · ${s.sections.map((x) => x.name).join(' · ')}` }),
      h('div', { class: 'row small muted' }, `${done} of ${tests.length} tests attempted`),
      h('div', { style: { maxWidth: '320px', marginTop: '6px' } }, bar(tests.length ? (done / tests.length) * 100 : 0, 'brand'))),
    h('span', { class: 'btn primary', text: 'Open →' }));
}

async function load() {
  mount(main, loadingPage());
  try {
    const [catalog, me] = await Promise.all([api('quiz.catalog'), api('user.me')]);
    const s = me.stats;
    const live = catalog.subjects.filter((x) => x.status === 'live');
    mount(main,
      pageHead({ title: `Hi, ${user.name.split(' ')[0]}`, subtitle: 'Pick a subject and start practising.' }),
      h('div', { class: 'grid cols-4', style: { marginBottom: '22px' } },
        stat('Tests taken', String(s.totalAttempts)),
        stat('Average score', pct(s.avgPercent)),
        stat('Best score', pct(s.bestPercent)),
        stat('Weakest unit', s.weakest ? `${s.weakest.subjectCode} · Unit ${s.weakest.unit}` : '—',
          s.weakest ? `${s.weakest.name} · ${pct(s.weakest.percent)} correct` : 'Take a test to see')),
      h('h2', { text: 'Your subjects' }),
      h('div', { class: 'stack', style: { margin: '10px 0 26px' } }, catalog.subjects.map(subjectCard)),
      h('div', { class: 'card-head' }, h('h2', { text: 'Recent attempts' }),
        me.recent.length ? h('a', { href: url('profile'), class: 'small', text: 'See all →' }) : null),
      dataTable({
        rows: me.recent.slice(0, 5),
        empty: live.length ? `No attempts yet. Open ${live[0].code} and start with Unit 1.` : 'No attempts yet.',
        onRowClick: (r) => { window.location.href = url('result', { id: r.id }); },
        columns: [
          { key: 'subjectCode', label: 'Subject', render: (r) => h('span', { class: 'badge brand', text: r.subjectCode }) },
          { key: 'testTitle', label: 'Test' },
          { key: 'score', label: 'Score', num: true, render: (r) => `${r.score} / ${r.total}` },
          { key: 'percent', label: '%', num: true, render: (r) => percentBadge(r.percent) },
          { key: 'timeTakenSec', label: 'Time', num: true, render: (r) => duration(r.timeTakenSec) },
          { key: 'submittedAt', label: 'When', render: (r) => ago(r.submittedAt) }
        ]
      }));
  } catch (err) {
    mount(main, errorState(err, load));
  }
}

load();
