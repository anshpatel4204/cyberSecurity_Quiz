// result.js: score summary, unit breakdown and answer review with explanations.
import { h, mount } from '../core/dom.js';
import { api } from '../core/api.js';
import { url, param } from '../core/router.js';
import { pct, duration, dateTime, grade } from '../core/format.js';
import { shell, pageHead, requireUser } from '../components/layout.js';
import { loadingPage, errorState } from '../components/ui.js';
import { ring, barRow } from '../components/widgets.js';

await requireUser();
const attemptId = param('id');
const main = shell({ active: 'dashboard', title: 'Result', narrow: true });

const MESSAGES = {
  ok: 'Excellent. You are well prepared for this unit.',
  brand: 'Good work. Review the questions you missed below.',
  warn: 'Fair. Revise the weaker topics in the MCQ Book and try again.',
  bad: 'Needs work. Read this test in the MCQ Book and go through the slides again, then retake the test.'
};

function reviewItem(q, i) {
  const status = !q.chosen ? 'skip' : q.chosen === q.a ? 'right' : 'wrong';
  return h('article', { class: 'review-item', dataset: { status } },
    h('div', { class: 'row' },
      h('span', { class: 'badge', text: `Q${i + 1}` }),
      h('span', { class: 'badge brand', text: `Unit ${q.unit}` }),
      h('span', { class: `badge ${status === 'right' ? 'ok' : 'bad'}`, text: status === 'right' ? 'Correct' : status === 'wrong' ? 'Wrong' : 'Not answered' })),
    h('div', { class: 'q', text: q.q }),
    ['a', 'b', 'c', 'd'].map((k) => {
      const isRight = k === q.a, isMine = k === q.chosen;
      return h('div', { class: `review-opt${isRight ? ' correct' : isMine ? ' wrong' : ''}` },
        h('span', { class: 'mark', 'aria-hidden': 'true', text: isRight ? '✓' : isMine ? '✗' : '•' }), h('span', { text: q.o[k] }),
        isRight ? h('span', { class: 'tag', text: isMine ? 'Your answer ✓' : 'Correct answer' }) : isMine ? h('span', { class: 'tag', text: 'Your answer' }) : null);
    }),
    h('div', { class: 'explain' }, h('b', { text: 'Why: ' }), q.e));
}

function render(res) {
  const a = res.attempt;
  const g = grade(a.percent);
  const counts = { all: res.review.length, wrong: 0, skip: 0, right: 0 };
  res.review.forEach((q) => { counts[!q.chosen ? 'skip' : q.chosen === q.a ? 'right' : 'wrong']++; });

  const list = h('div');
  const filters = h('div', { class: 'pills', role: 'group', 'aria-label': 'Filter questions' });
  let filter = 'all';
  function draw() {
    mount(filters, [['all', 'All'], ['wrong', 'Wrong'], ['skip', 'Not answered'], ['right', 'Correct']].map(([k, label]) =>
      h('button', { class: filter === k ? 'active' : '', 'aria-pressed': String(filter === k), text: `${label} (${counts[k]})`, onClick: () => { filter = k; draw(); } })));
    const items = res.review.map((q, i) => reviewItem(q, i)).filter((el) => filter === 'all' || el.dataset.status === filter);
    mount(list, items.length ? items : h('div', { class: 'empty-state', text: 'No questions in this view.' }));
  }
  draw();

  document.title = `Result · ${a.subjectCode} · ${a.testTitle}`;
  mount(main,
    pageHead({ title: 'Your result', subtitle: `${a.subjectName} · ${a.testTitle}`,
      crumbs: [{ label: 'Dashboard', href: url('dashboard') }, { label: a.subjectCode, href: url('subject', { id: a.subjectId }) }, { label: 'Result' }] }),
    h('section', { class: 'card pad-lg' },
      h('div', { class: 'result-top' },
        ring(a.percent, String(a.score), `out of ${a.total}`),
        h('div', null,
          h('div', { class: 'row' }, h('span', { class: `badge ${g.tone}`, text: g.label }), h('span', { class: 'badge', text: `Attempt ${a.attemptNo}` }),
            a.status === 'late' ? h('span', { class: 'badge warn', text: 'Submitted late' }) : null),
          h('h2', { style: { margin: '10px 0 4px' }, text: `${pct(a.percent)} · ${a.score} correct` }),
          h('p', { class: 'muted', text: MESSAGES[g.tone] || '' }),
          h('p', { class: 'small muted' }, `Time taken: ${duration(a.timeTakenSec)} · Submitted ${dateTime(a.submittedAt)}`),
          h('div', { class: 'row' },
            h('a', { class: 'btn primary', href: url('quiz', { test: a.testId }), text: 'Retake test' }),
            h('a', { class: 'btn', href: url('study', { id: a.subjectId, test: a.testId }), text: 'Read in MCQ Book' }),
            h('a', { class: 'btn', href: url('subject', { id: a.subjectId }), text: `All ${a.subjectCode} tests` }))))),
    a.units.length > 1 ? h('section', { class: 'card', style: { marginTop: '16px' } },
      h('h2', { text: 'Unit-wise score' }),
      a.units.map((u) => barRow(`Unit ${u.unit} · ${u.name}`, `${u.correct} / ${u.total}`, u.percent))) : null,
    h('section', { style: { marginTop: '22px' } },
      h('div', { class: 'card-head' }, h('h2', { text: 'Review your answers' })),
      filters, h('div', { style: { height: '14px' } }), list));
}

async function load() {
  mount(main, loadingPage());
  try {
    const cached = sessionStorage.getItem(`csfp.result.${attemptId}`);
    render(cached ? JSON.parse(cached) : await api('quiz.review', { attemptId }));
  } catch (err) {
    mount(main, errorState(err, load));
  }
}

load();
