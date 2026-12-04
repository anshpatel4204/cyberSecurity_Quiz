// subject.js: one subject (CSF, EH, DF, …): its MCQ Book (read online / PDF), sections (Theory) and unit-wise tests.
import { h, mount } from '../core/dom.js';
import { api } from '../core/api.js';
import { url, param } from '../core/router.js';
import { ago } from '../core/format.js';
import { shell, pageHead, requireUser } from '../components/layout.js';
import { loadingPage, errorState } from '../components/ui.js';
import { percentBadge } from '../components/widgets.js';
import { downloadStudyPdf } from '../utils/download.js';

await requireUser();
const main = shell({ active: 'dashboard', title: 'Subject' });

function testCard(t) {
  return h('div', { class: 'card test-card' },
    h('div', null,
      h('div', { class: 'meta' },
        h('span', { class: 'badge brand', text: t.unit ? `Unit ${t.unit}` : 'All units' }),
        h('span', { class: 'badge', text: `${t.questions} questions` }),
        h('span', { class: 'badge', text: `${t.minutes} min` })),
      h('h3', { style: { marginTop: '10px' }, text: t.title.replace(/^Unit \d+ · /, '') })),
    h('div', { class: 'small muted' },
      t.attempts ? `${t.attempts} attempt${t.attempts > 1 ? 's' : ''} · last ${ago(t.lastAt)}` : 'Not attempted yet'),
    h('div', { class: 'foot' },
      h('div', { class: 'best' }, 'Best ', t.bestPercent === null ? h('b', { text: '—' }) : percentBadge(t.bestPercent)),
      h('a', { class: `btn ${t.attempts ? '' : 'primary'}`, href: url('quiz', { test: t.id }), text: t.attempts ? 'Retake' : 'Start' })));
}

function studyCard(subject) {
  const total = subject.sections.reduce((n, sec) => n + sec.tests.reduce((m, t) => m + t.questions, 0), 0);
  const download = subject.hasStudyPdf ? h('button', { class: 'btn', type: 'button', text: '⬇ Download PDF' }) : null;
  if (download) download.addEventListener('click', () => downloadStudyPdf(subject.id, download));
  return h('section', { class: 'card study-card' },
    h('div', { class: 'book', 'aria-hidden': 'true', text: 'MCQ' }),
    h('div', null,
      h('h3', { text: 'MCQ Book' }),
      h('p', { class: 'muted small', text: `All ${total} questions of this subject with answers and explanations, grouped like the tests below. Read them, then take the test.` })),
    h('div', { class: 'actions' },
      h('a', { class: 'btn primary', href: url('study', { id: subject.id }), text: 'Read online' }), download));
}

async function load() {
  mount(main, loadingPage());
  try {
    const { subjects } = await api('quiz.catalog');
    const subject = subjects.find((s) => s.id === param('id')) || subjects[0];
    document.title = `${subject.code} · ${document.title.split(' · ').pop()}`;
    const crumbs = [{ label: 'Dashboard', href: url('dashboard') }, { label: subject.code }];
    if (subject.status !== 'live' || !subject.sections.length) {
      mount(main, pageHead({ title: subject.name, subtitle: subject.description, crumbs }),
        h('div', { class: 'card empty-state' }, h('h3', { text: 'Coming soon' }),
          h('p', { text: 'Tests for this subject are being prepared. Check back in a few days.' }),
          h('a', { class: 'btn', href: url('dashboard'), text: 'Back to dashboard' })));
      return;
    }
    let section = subject.sections.find((s) => s.id === param('section')) || subject.sections[0];

    const tabs = h('div', { class: 'tabs', role: 'tablist' });
    const body = h('div');
    function draw() {
      mount(tabs, subject.sections.map((s) => h('button', {
        role: 'tab', 'aria-selected': String(s.id === section.id), class: s.id === section.id ? 'active' : '', text: s.name,
        onClick: () => { section = s; history.replaceState(null, '', url('subject', { id: subject.id, section: s.id })); draw(); }
      })));
      const attempted = section.tests.filter((t) => t.attempts).length;
      mount(body,
        h('p', { class: 'muted', text: `${section.description} · ${attempted}/${section.tests.length} attempted` }),
        h('div', { class: 'grid cols-3' }, section.tests.map(testCard)));
    }
    draw();
    mount(main,
      pageHead({ title: subject.name, subtitle: subject.description, crumbs }),
      studyCard(subject), tabs, body);
  } catch (err) {
    mount(main, errorState(err, load));
  }
}

load();
