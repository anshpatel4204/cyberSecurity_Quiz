// study.js: a subject's MCQ Book: every test's questions with answers and explanations,
// grouped like the tests, with search, a "Hide answers" self-check mode and the PDF download.
import { h, mount } from '../core/dom.js';
import { api } from '../core/api.js';
import { url, param } from '../core/router.js';
import { shell, pageHead, requireUser } from '../components/layout.js';
import { loadingPage, errorState } from '../components/ui.js';
import { downloadStudyPdf } from '../utils/download.js';

await requireUser();
const main = shell({ active: 'dashboard', title: 'MCQ Book' });

const KEYS = ['a', 'b', 'c', 'd'];
const PREF = 'mcp.study.hideAnswers';
const loadPref = () => { try { return localStorage.getItem(PREF) === '1'; } catch { return false; } };
const savePref = (v) => { try { localStorage.setItem(PREF, v ? '1' : '0'); } catch { /* storage unavailable */ } };

let book;
let current;
let hide = loadPref();
let query = '';
const revealed = new Set();
const els = {};

const tabLabel = (t) => (t.unit ? `Unit ${t.unit}` : 'Full Mock');

function questionCard(q, n, test) {
  const show = !hide || revealed.has(q.id);
  const tag = query ? `${tabLabel(test)} · Q${n}` : test.unit ? null : `Unit ${q.unit}`;
  const card = h('article', { class: 'study-q' },
    h('div', { class: 'qt' }, h('span', { class: 'n', text: query ? '•' : `${n}.` }), h('span', { class: 'grow', text: q.q }),
      tag ? h('span', { class: 'badge', text: tag }) : null),
    h('div', { class: 'study-opts' }, KEYS.map((k) => {
      const right = show && k === q.a;
      return h('div', { class: `study-opt${right ? ' correct' : ''}` },
        h('b', { text: `${k.toUpperCase()}.` }), h('span', { text: q.o[k] }), right ? h('span', { class: 'tick', text: ' ✓' }) : null);
    })),
    show
      ? h('div', { class: 'explain' }, h('b', { text: 'Why: ' }), q.e)
      : h('button', { class: 'btn sm', type: 'button', text: 'Show answer',
        onClick: () => { revealed.add(q.id); card.replaceWith(questionCard(q, n, test)); } }));
  return card;
}

function matches(q, words) {
  const text = `${q.q} ${Object.values(q.o).join(' ')} ${q.e}`.toLowerCase();
  return words.every((w) => text.includes(w));
}

function drawTabs() {
  mount(els.tabs, book.tests.map((t) => h('button', {
    role: 'tab', 'aria-selected': String(!query && t.id === current.id), class: !query && t.id === current.id ? 'active' : '', text: tabLabel(t),
    onClick: () => {
      current = t; query = ''; els.search.value = '';
      history.replaceState(null, '', url('study', { id: book.subject.id, test: t.id }));
      draw(); window.scrollTo({ top: 0 });
    }
  })));
}

function draw() {
  drawTabs();
  if (query) {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = [];
    book.tests.forEach((t) => t.questions.forEach((q, i) => { if (matches(q, words)) hits.push({ q, n: i + 1, t }); }));
    mount(els.list,
      h('p', { class: 'muted', text: `${hits.length} question${hits.length === 1 ? '' : 's'} match "${query}" across all tests.` }),
      hits.slice(0, 120).map((x) => questionCard(x.q, x.n, x.t)),
      hits.length > 120 ? h('p', { class: 'muted', text: 'Showing the first 120. Type more words to narrow it down.' }) : null);
    return;
  }
  mount(els.list,
    h('div', { class: 'row between study-head' },
      h('div', null, h('h2', { text: current.title }), h('p', { class: 'muted small', text: `${current.questions.length} questions · ${current.minutes}-minute test` })),
      h('a', { class: 'btn', href: url('quiz', { test: current.id }), text: 'Take this test →' })),
    current.questions.map((q, i) => questionCard(q, i + 1, current)),
    h('section', { class: 'card study-done' },
      h('div', null, h('h3', { text: `Finished ${tabLabel(current)}?` }),
        h('p', { class: 'muted', text: 'Take the test now. In the test the questions and options are in a different order, so you need the answer, not its letter.' })),
      h('a', { class: 'btn primary', href: url('quiz', { test: current.id }), text: `Take the ${tabLabel(current)} test →` })));
}

async function load() {
  mount(main, loadingPage());
  try {
    book = await api('study.book', { subjectId: param('id') });
    const s = book.subject;
    document.title = `${s.code} MCQ Book · ${document.title.split(' · ').pop()}`;
    current = book.tests.find((t) => t.id === param('test')) || book.tests[0];

    els.tabs = h('div', { class: 'tabs', role: 'tablist' });
    els.list = h('div');
    els.search = h('input', { class: 'input', type: 'search', placeholder: `Search all ${s.code} questions`, 'aria-label': 'Search questions' });
    let timer;
    els.search.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => { query = els.search.value.trim().length >= 2 ? els.search.value.trim() : ''; draw(); }, 200);
    });
    const hideBox = h('input', { type: 'checkbox', id: 'hide-answers', checked: hide });
    hideBox.addEventListener('change', () => { hide = hideBox.checked; savePref(hide); revealed.clear(); draw(); });
    const download = h('button', { class: 'btn', type: 'button', text: '⬇ Download PDF' });
    download.addEventListener('click', () => downloadStudyPdf(s.id, download));

    mount(main,
      pageHead({ title: `${s.code} MCQ Book`, subtitle: `${s.name} · all ${book.tests.reduce((n, t) => n + t.questions.length, 0)} questions with answers`,
        crumbs: [{ label: 'Dashboard', href: url('dashboard') }, { label: s.code, href: url('subject', { id: s.id }) }, { label: 'MCQ Book' }],
        actions: s.pdf ? download : null }),
      h('div', { class: 'card study-bar' },
        h('div', { class: 'search' }, els.search),
        h('label', { class: 'switch', for: 'hide-answers' }, hideBox,
          h('span', null, h('b', { text: 'Hide answers' }), h('span', { class: 'hint', text: 'Test yourself first, then tap "Show answer".' })))),
      els.tabs, els.list);
    draw();
  } catch (err) {
    mount(main, errorState(err, load));
  }
}

load();
