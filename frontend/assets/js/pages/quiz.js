// quiz.js: test intro, the timed quiz, and submission. Progress survives a page refresh.
import { h, mount } from '../core/dom.js';
import { api } from '../core/api.js';
import { url, param, go } from '../core/router.js';
import { pct, clock } from '../core/format.js';
import { shell, pageHead, requireUser } from '../components/layout.js';
import { loadingPage, errorState, busy, confirmDialog, showMessage, toast } from '../components/ui.js';

await requireUser();
const testId = param('test');
const main = shell({ active: 'dashboard', title: 'Test' });
const STORE = `csfp.quiz.${testId}`;
const KEYS = ['a', 'b', 'c', 'd'];

let S = null;            // { attempt, questions, order, answers, flags, idx, endsAt }
let ticker = null;
let submitting = false;

const save = () => { try { sessionStorage.setItem(STORE, JSON.stringify(S)); } catch { /* storage full or blocked */ } };
const restore = () => { try { return JSON.parse(sessionStorage.getItem(STORE)); } catch { return null; } };
const forget = () => sessionStorage.removeItem(STORE);

function shuffle(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/* ---------- intro ---------- */
async function intro() {
  mount(main, loadingPage());
  try {
    const { subjects } = await api('quiz.catalog');
    let test, subject;
    for (const s of subjects) for (const sec of s.sections) for (const t of sec.tests) if (t.id === testId) { test = t; subject = s; }
    if (!test) throw new Error('This test does not exist.');
    document.title = `${test.title} · ${document.title.split(' · ').pop()}`;
    const msg = h('div');
    const start = h('button', { class: 'btn primary lg', text: test.attempts ? 'Start a new attempt' : 'Start test' });
    start.addEventListener('click', () => busy(start, async () => {
      try {
        const res = await api('quiz.start', { testId });
        S = { attempt: res.attempt, questions: res.questions, order: shuffle(res.questions.map((q) => q.id)),
          optOrder: Object.fromEntries(res.questions.map((q) => [q.id, shuffle(KEYS)])),
          answers: {}, flags: {}, idx: 0, endsAt: Date.now() + res.attempt.minutes * 60000 };
        save();
        runQuiz();
      } catch (err) { showMessage(msg, 'error', err.message); }
    }));
    mount(main,
      pageHead({ title: test.title, subtitle: subject.name,
        crumbs: [{ label: 'Dashboard', href: url('dashboard') }, { label: subject.code, href: url('subject', { id: subject.id }) }, { label: 'Test' }] }),
      h('div', { class: 'card pad-lg', style: { maxWidth: '720px' } },
        h('h2', { text: 'Before you begin' }),
        h('ul', { class: 'stack', style: { gap: '6px', paddingLeft: '18px', margin: '10px 0 18px' } },
          h('li', null, h('b', { text: `${test.questions} multiple-choice questions` }), ', 1 mark each, no negative marking.'),
          h('li', null, 'Time limit: ', h('b', { text: `${test.minutes} minutes` }), '. The test submits itself when the timer reaches zero.'),
          h('li', { text: 'Questions and their options appear in random order, so learn the answer, not its letter. You can go back, change answers and mark questions for review.' }),
          h('li', null, 'Keyboard: ', h('span', { class: 'kbd', text: 'A' }), '–', h('span', { class: 'kbd', text: 'D' }), ' choose an option, ',
            h('span', { class: 'kbd', text: '←' }), ' ', h('span', { class: 'kbd', text: '→' }), ' move between questions.'),
          h('li', { text: 'Your answers are kept if the page refreshes. Your score is saved after you submit.' })),
        test.attempts ? h('p', { class: 'muted' }, `You have taken this test ${test.attempts} time(s). Best score: ${pct(test.bestPercent)}.`) : null,
        msg,
        h('div', { class: 'row' }, start, h('a', { class: 'btn ghost', href: url('subject', { id: subject.id }), text: 'Back' }))));
  } catch (err) {
    mount(main, errorState(err, intro));
  }
}

/* ---------- quiz ---------- */
const byId = () => Object.fromEntries(S.questions.map((q) => [q.id, q]));
let Q = {};
let els = {};

function runQuiz() {
  Q = byId();
  document.title = `${S.attempt.title} · in progress`;
  els = {
    timer: h('div', { class: 'timer', 'aria-live': 'off' }),
    timerInline: h('div', { class: 'timer timer-inline', 'aria-label': 'Time left' }),
    count: h('div', { class: 'qcount' }),
    unit: h('span', { class: 'badge brand' }),
    text: h('div', { class: 'qtext', id: 'qtext' }),
    opts: h('div', { class: 'opts', role: 'radiogroup', 'aria-labelledby': 'qtext' }),
    prev: h('button', { class: 'btn', text: '← Previous', onClick: () => move(-1) }),
    next: h('button', { class: 'btn primary', text: 'Next →', onClick: () => move(1) }),
    flag: h('button', { class: 'btn ghost', onClick: toggleFlag }),
    palette: h('div', { class: 'palette' }),
    answered: h('div', { class: 'small muted' }),
    msg: h('div'),
    submit: h('button', { class: 'btn primary block', text: 'Submit test', onClick: () => confirmSubmit() })
  };
  mount(main,
    h('div', { class: 'quiz-layout' },
      h('section', { class: 'card pad-lg' },
        h('div', { class: 'row between' }, h('div', { class: 'row' }, els.unit, els.count), els.timerInline),
        els.text, els.opts,
        h('div', { class: 'quiz-nav' }, els.prev, els.flag, els.next)),
      h('aside', { class: 'quiz-side stack' },
        h('div', { class: 'card timer-card' },
          h('div', { class: 'row between' }, h('span', { class: 'muted small', text: 'Time left' }), els.timer),
          h('div', { class: 'small muted', style: { marginTop: '4px' }, text: S.attempt.title })),
        h('div', { class: 'card' },
          h('div', { class: 'row between' }, h('b', { text: 'Questions' }), els.answered),
          els.palette,
          h('div', { class: 'legend' }, h('span', null, h('i', { class: 'a' }), 'Answered'), h('span', null, h('i'), 'Not answered'),
            h('span', null, h('i', { class: 'f' }), 'Marked')),
          h('div', { style: { height: '12px' } }),
          els.msg, els.submit))));
  renderQuestion();
  tick();
  clearInterval(ticker);
  ticker = setInterval(tick, 1000);
}

function renderQuestion() {
  const id = S.order[S.idx], q = Q[id], total = S.order.length;
  els.unit.textContent = `Unit ${q.unit}`;
  els.count.textContent = `Question ${S.idx + 1} of ${total}`;
  els.text.textContent = q.q;
  // Options are shown in this attempt's shuffled order and labelled A–D by position; answers keep the real option key.
  mount(els.opts, optionOrder(id).map((k, i) => {
    const selected = S.answers[id] === k;
    return h('button', { class: `opt${selected ? ' selected' : ''}`, role: 'radio', 'aria-checked': String(selected), onClick: () => choose(k) },
      h('span', { class: 'key', text: KEYS[i].toUpperCase() }), h('span', { text: q.o[k] }));
  }));
  els.prev.disabled = S.idx === 0;
  els.next.textContent = S.idx === total - 1 ? 'Finish' : 'Next →';
  els.flag.textContent = S.flags[id] ? '★ Marked for review' : '☆ Mark for review';
  renderPalette();
}

function renderPalette() {
  mount(els.palette, S.order.map((id, i) => h('button', {
    class: [S.answers[id] ? 'answered' : '', S.flags[id] ? 'flagged' : '', i === S.idx ? 'current' : ''].join(' '),
    'aria-label': `Question ${i + 1}${S.answers[id] ? ', answered' : ''}${S.flags[id] ? ', marked' : ''}`,
    text: String(i + 1), onClick: () => { S.idx = i; save(); renderQuestion(); }
  })));
  els.answered.textContent = `${Object.keys(S.answers).length}/${S.order.length} answered`;
}

function optionOrder(id) { return (S.optOrder && S.optOrder[id]) || KEYS; }

function choose(k) { S.answers[S.order[S.idx]] = k; save(); renderQuestion(); }
function toggleFlag() { const id = S.order[S.idx]; S.flags[id] = !S.flags[id]; if (!S.flags[id]) delete S.flags[id]; save(); renderQuestion(); }
function move(d) {
  const n = S.idx + d;
  if (n < 0) return;
  if (n >= S.order.length) { confirmSubmit(); return; }
  S.idx = n; save(); renderQuestion();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function tick() {
  const left = S.endsAt - Date.now();
  for (const t of [els.timer, els.timerInline]) {
    t.textContent = clock(left);
    t.classList.toggle('low', left <= 5 * 60000);
  }
  if (left <= 0) { clearInterval(ticker); submit(true); }
}

async function confirmSubmit() {
  const answered = Object.keys(S.answers).length, total = S.order.length, flagged = Object.keys(S.flags).length;
  const parts = [`You answered ${answered} of ${total} questions.`];
  if (total - answered) parts.push(`${total - answered} unanswered will be marked wrong.`);
  if (flagged) parts.push(`${flagged} marked for review.`);
  parts.push('You cannot change answers after submitting.');
  if (await confirmDialog('Submit the test?', parts.join(' '), 'Submit now')) submit(false);
}

async function submit(auto) {
  if (submitting) return;
  submitting = true;
  clearInterval(ticker);
  els.submit.disabled = true;
  showMessage(els.msg, 'info', auto ? 'Time is up. Submitting your answers…' : 'Submitting your answers…');
  try {
    const res = await api('quiz.submit', { attemptToken: S.attempt.token, answers: S.answers });
    try { sessionStorage.setItem(`csfp.result.${res.attempt.id}`, JSON.stringify(res)); } catch { /* ignore */ }
    forget();
    window.removeEventListener('beforeunload', guard);
    go('result', { id: res.attempt.id });
  } catch (err) {
    submitting = false;
    els.submit.disabled = false;
    showMessage(els.msg, 'error', `${err.message} Your answers are still saved on this device. Press Submit to try again.`);
    toast('Submission failed. Try again.', 'error');
  }
}

function guard(e) {
  if (S && !submitting) { e.preventDefault(); e.returnValue = ''; }
}

document.addEventListener('keydown', (e) => {
  if (!S || submitting || e.ctrlKey || e.metaKey || e.altKey) return;
  if (document.querySelector('.modal-back') || /input|textarea|select/i.test(e.target.tagName)) return;
  const k = e.key.toLowerCase();
  const map = { 1: 'a', 2: 'b', 3: 'c', 4: 'd' };
  const pos = KEYS.indexOf(map[k] || k); // the Nth option on screen, whatever its real key
  if (pos >= 0) { e.preventDefault(); choose(optionOrder(S.order[S.idx])[pos]); }
  else if (e.key === 'ArrowRight') move(1);
  else if (e.key === 'ArrowLeft') move(-1);
});
window.addEventListener('beforeunload', guard);

/* ---------- start ---------- */
if (!testId) {
  go('dashboard');
} else {
  const saved = restore();
  if (saved && saved.attempt && saved.endsAt > Date.now() - 10 * 60000) {
    S = saved;
    toast('Resumed your test in progress.');
    runQuiz();
  } else {
    if (saved) forget();
    intro();
  }
}
