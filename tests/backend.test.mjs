/**
 * Backend tests: run the real Apps Script code in the local simulator.
 * Usage: node --test tests/
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pbkdf2Sync, createHash, createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRuntime } from '../tools/gas-sim/index.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(root, 'backend', 'src');
const BANK = JSON.parse(readFileSync(join(root, 'content', 'csf', 'question-bank.json'), 'utf8'));

function fresh() { const rt = createRuntime({ srcDir: SRC }); rt.setup(); return rt; }
function ok(res) { assert.equal(res.ok, true, JSON.stringify(res.error)); return res.data; }
function fail(res, code) { assert.equal(res.ok, false, 'expected failure'); assert.equal(res.error.code, code, res.error.message); return res.error; }

function register(rt, { name = 'Riya Shah', email = 'riya.shah@gmail.com', password = 'Secure123' } = {}) {
  ok(rt.post({ action: 'auth.registerStart', name, email, password }));
  return ok(rt.post({ action: 'auth.registerVerify', email, code: rt.lastCode(email) }));
}

test('crypto primitives match Node', () => {
  const rt = fresh();
  const S = rt.context.Security;
  assert.equal(S.sha256Hex('abc'), createHash('sha256').update('abc').digest('hex'));
  assert.equal(S.sha256Hex('x'.repeat(200)), createHash('sha256').update('x'.repeat(200)).digest('hex'));
  assert.equal(S.hmacHex('key', 'The quick brown fox'), createHmac('sha256', 'key').update('The quick brown fox').digest('hex'));
  const salt = '00112233445566778899aabbccddeeff';
  assert.equal(S.pbkdf2('Pässword1', salt, 1000), pbkdf2Sync('Pässword1', Buffer.from(salt, 'hex'), 1000, 32, 'sha256').toString('hex'));
  const t = S.sign({ a: 1, exp: Date.now() + 1000 });
  assert.deepEqual(S.verify(t).a, 1);
  assert.equal(S.verify(t.slice(0, -2) + 'xx'), null);
  assert.match(S.randomOtp(), /^\d{6}$/);
});

test('setup creates the four sheets, is safe to re-run and upgrades empty old layouts', () => {
  const rt = fresh();
  assert.deepEqual(rt.ss.getSheets().map((s) => s.getName()), ['Users', 'Attempts', 'Answers', 'AuditLog']);
  assert.equal(rt.ss.getSheetByName('Users').data[0][0], 'UserId');
  assert.equal(rt.get().data.service, 'MCA Cyber Practice Portal');
  // an older, empty Attempts header gets replaced
  const att = rt.ss.getSheetByName('Attempts');
  att.data = [['AttemptId', 'UserId', 'Name', 'Email', 'Subject', 'TestId', 'TestTitle', 'AttemptNo', 'Score', 'Total', 'Percent',
    'Unit 1', 'Unit 2', 'Unit 3', 'Unit 4', 'Unit 5', 'TimeTakenSec', 'StartedAt', 'SubmittedAt', 'Status']];
  rt.setup();
  assert.deepEqual(att.data[0].filter(Boolean), [...rt.context.CONFIG.SHEETS.ATTEMPTS.columns]);
  // but a sheet that already holds data in an old layout is never rewritten
  att.data[0][5] = 'Old'; att.data.push(['x', 'y']);
  assert.throws(() => rt.setup(), /older column layout/);
});

test('temporary and unknown email providers are rejected', () => {
  const rt = fresh();
  for (const email of ['x@yopmail.com', 'x@mailinator.com', 'abc@tempmail.dev', 'a@guerrillamail.com', 'q@random-domain.xyz']) {
    fail(rt.post({ action: 'auth.registerStart', name: 'Test User', email, password: 'Secure123' }), 'EMAIL_NOT_ALLOWED');
  }
  assert.equal(rt.mails.length, 0);
});

test('register once with an email code, then log in with a password', () => {
  const rt = fresh();
  const start = ok(rt.post({ action: 'auth.registerStart', name: 'Riya Shah', email: 'Riya.Shah@gmail.com', password: 'Secure123' }));
  assert.equal(start.maskedEmail, 'ri•••@gmail.com');
  assert.equal(rt.sheet('Users').length, 0, 'nothing saved before verification');
  fail(rt.post({ action: 'auth.registerVerify', email: 'riya.shah@gmail.com', code: '000000' === rt.lastCode() ? '111111' : '000000' }), 'OTP_WRONG');
  const s = ok(rt.post({ action: 'auth.registerVerify', email: 'riya.shah@gmail.com', code: rt.lastCode() }));
  assert.equal(s.user.name, 'Riya Shah');
  assert.equal(s.user.role, 'student');
  const users = rt.sheet('Users');
  assert.equal(users.length, 1);
  assert.notEqual(users[0].PasswordHash, 'Secure123');
  // second code for the same sign-up cannot be reused
  fail(rt.post({ action: 'auth.registerVerify', email: 'riya.shah@gmail.com', code: rt.lastCode() }), 'OTP_EXPIRED');
  const mailsBefore = rt.mails.length;
  const login = ok(rt.post({ action: 'auth.login', email: 'riya.shah@gmail.com', password: 'Secure123' }));
  assert.ok(login.token);
  assert.equal(rt.mails.length, mailsBefore, 'login sends no email');
});

test('one inbox = one account (Gmail dots and +tags)', () => {
  const rt = fresh();
  register(rt, { email: 'riya.shah@gmail.com' });
  fail(rt.post({ action: 'auth.registerStart', name: 'Riya Two', email: 'r.i.y.a.shah+second@gmail.com', password: 'Secure123' }), 'ACCOUNT_EXISTS');
  fail(rt.post({ action: 'auth.registerStart', name: 'Riya Three', email: 'riyashah@googlemail.com', password: 'Secure123' }), 'ACCOUNT_EXISTS');
});

test('admin email gets the admin role', () => {
  const rt = fresh();
  const s = register(rt, { name: 'Ansh Patel', email: 'anshpatel4204@gmail.com' });
  assert.equal(s.user.role, 'admin');
});

test('input validation and formula safety', () => {
  const rt = fresh();
  fail(rt.post({ action: 'auth.registerStart', name: '=HYPERLINK("http://x","y")', email: 'a@gmail.com', password: 'Secure123' }), 'BAD_REQUEST');
  fail(rt.post({ action: 'auth.registerStart', name: 'Okay Name', email: 'a@gmail.com', password: 'short' }), 'BAD_REQUEST');
  fail(rt.post({ action: 'auth.registerStart', name: 'Okay Name', email: 'a@gmail.com', password: 'onlyletters' }), 'BAD_REQUEST');
  // the Db layer escapes formula-like text (the simulator throws if it is not escaped)
  rt.context.Db.audit('=cmd|calc', '+evil', '@SUM(A1)');
  assert.equal(rt.sheet('AuditLog').at(-1).Email, '=cmd|calc');
  fail(rt.post('not json'), 'BAD_REQUEST');
  fail(rt.post({ action: 'nope' }), 'NOT_FOUND');
});

test('wrong passwords lock the account for 15 minutes', () => {
  const rt = fresh();
  register(rt);
  for (let i = 0; i < 5; i++) fail(rt.post({ action: 'auth.login', email: 'riya.shah@gmail.com', password: 'Wrong1234' }), 'LOGIN_FAILED');
  fail(rt.post({ action: 'auth.login', email: 'riya.shah@gmail.com', password: 'Secure123' }), 'ACCOUNT_LOCKED');
  rt.advance(16 * 60 * 1000);
  ok(rt.post({ action: 'auth.login', email: 'riya.shah@gmail.com', password: 'Secure123' }));
  fail(rt.post({ action: 'auth.login', email: 'nobody@gmail.com', password: 'Secure123' }), 'LOGIN_FAILED');
});

test('code requests are rate limited per email', () => {
  const rt = fresh();
  for (let i = 0; i < 3; i++) ok(rt.post({ action: 'auth.registerStart', name: 'Riya Shah', email: 'riya.shah@gmail.com', password: 'Secure123' }));
  fail(rt.post({ action: 'auth.registerStart', name: 'Riya Shah', email: 'riya.shah@gmail.com', password: 'Secure123' }), 'RATE_LIMITED');
});

test('sessions: tampered or expired tokens are rejected', () => {
  const rt = fresh();
  const s = register(rt);
  ok(rt.post({ action: 'user.me', token: s.token }));
  fail(rt.post({ action: 'user.me', token: s.token.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')) }), 'AUTH_REQUIRED');
  fail(rt.post({ action: 'user.me' }), 'AUTH_REQUIRED');
  rt.advance(8 * 86400000);
  fail(rt.post({ action: 'user.me', token: s.token }), 'AUTH_REQUIRED');
});

test('quiz: catalog, start without answers, submit, idempotent, review', () => {
  const rt = fresh();
  const { token } = register(rt);
  const cat = ok(rt.post({ action: 'quiz.catalog', token }));
  assert.equal(cat.subjects.length, 1);
  assert.equal(cat.subjects[0].code, 'CSF');
  assert.equal(cat.subjects[0].units['2'], 'Networking Fundamentals');
  assert.equal(cat.subjects[0].sections[0].name, 'Theory');
  assert.equal(cat.subjects[0].sections[0].tests.length, 6);

  const st = ok(rt.post({ action: 'quiz.start', token, testId: 'csf-u1' }));
  assert.equal(st.questions.length, 50);
  assert.ok(st.questions.every((q) => q.a === undefined && q.e === undefined), 'no answers sent before submit');

  const answers = Object.fromEntries(BANK.u1.map((q, i) => [q.id, i < 40 ? q.a : (q.a === 'a' ? 'b' : 'a')]));
  delete answers[BANK.u1[49].id]; // one skipped
  rt.advance(12 * 60 * 1000);
  const res = ok(rt.post({ action: 'quiz.submit', token, attemptToken: st.attempt.token, answers }));
  assert.equal(res.attempt.score, 40);
  assert.equal(res.attempt.percent, 80);
  assert.equal(res.attempt.status, 'completed');
  assert.equal(res.attempt.timeTakenSec, 720);
  assert.equal(res.review.length, 50);
  assert.ok(res.review.every((q) => q.a && q.e));
  assert.equal(res.review.find((q) => q.id === BANK.u1[49].id).chosen, null);
  assert.equal(res.attempt.subjectCode, 'CSF');
  assert.deepEqual(res.attempt.units, [{ unit: 1, name: 'Cybersecurity Fundamentals', correct: 40, total: 50, percent: 80 }]);
  assert.equal(rt.sheet('Attempts')[0].UnitScores, 'U1 40/50');
  assert.equal(rt.sheet('Answers')[0].Subject, 'csf');

  const again = ok(rt.post({ action: 'quiz.submit', token, attemptToken: st.attempt.token, answers: {} }));
  assert.equal(again.attempt.id, res.attempt.id);
  assert.equal(again.attempt.score, 40, 'resubmitting returns the stored result');
  assert.equal(rt.sheet('Attempts').length, 1);
  assert.equal(rt.sheet('Answers').length, 50);

  const rv = ok(rt.post({ action: 'quiz.review', token, attemptId: res.attempt.id }));
  assert.equal(rv.attempt.score, 40);
  const hist = ok(rt.post({ action: 'quiz.history', token }));
  assert.equal(hist.attempts.length, 1);
});

test('quiz: mock test unit breakdown, late submissions, other users cannot submit', () => {
  const rt = fresh();
  const a = register(rt);
  const b = register(rt, { name: 'Karan Mehta', email: 'karan@outlook.com' });
  const st = ok(rt.post({ action: 'quiz.start', token: a.token, testId: 'csf-mock' }));
  fail(rt.post({ action: 'quiz.submit', token: b.token, attemptToken: st.attempt.token, answers: {} }), 'ATTEMPT_INVALID');
  rt.advance(70 * 60 * 1000);
  const answers = Object.fromEntries(BANK.mock.map((q) => [q.id, q.unit === 3 ? 'z' : q.a]));
  const res = ok(rt.post({ action: 'quiz.submit', token: a.token, attemptToken: st.attempt.token, answers }));
  assert.equal(res.attempt.status, 'late');
  assert.equal(res.attempt.timeTakenSec, 3600);
  assert.deepEqual(res.attempt.units.map((u) => [u.unit, u.correct, u.total]), [[1, 10, 10], [2, 10, 10], [3, 0, 10], [4, 10, 10], [5, 10, 10]]);
  fail(rt.post({ action: 'quiz.review', token: b.token, attemptId: res.attempt.id }), 'NOT_FOUND');
  fail(rt.post({ action: 'quiz.start', token: a.token, testId: 'nope' }), 'NOT_FOUND');
});

test('profile: stats, rename, change password signs out other sessions', () => {
  const rt = fresh();
  const { token } = register(rt);
  for (const pct of [30, 45]) {
    const st = ok(rt.post({ action: 'quiz.start', token, testId: 'csf-u2' }));
    const n = Math.round(pct / 2);
    const answers = Object.fromEntries(BANK.u2.slice(0, n).map((q) => [q.id, q.a]));
    ok(rt.post({ action: 'quiz.submit', token, attemptToken: st.attempt.token, answers }));
  }
  const me = ok(rt.post({ action: 'user.me', token }));
  assert.equal(me.stats.totalAttempts, 2);
  assert.equal(me.stats.subjects.length, 1);
  assert.equal(me.stats.subjects[0].tests[0].bestPercent, 46);
  assert.equal(me.stats.subjects[0].tests[0].attempts, 2);
  assert.equal(me.stats.weakest.unit, 2);
  assert.equal(me.stats.weakest.subjectCode, 'CSF');
  assert.equal(me.recent[0].attemptNo, 2);

  ok(rt.post({ action: 'user.updateProfile', token, name: 'Riya K Shah' }));
  fail(rt.post({ action: 'user.changePassword', token, currentPassword: 'nope', newPassword: 'NewPass123' }), 'WRONG_PASSWORD');
  const changed = ok(rt.post({ action: 'user.changePassword', token, currentPassword: 'Secure123', newPassword: 'NewPass123' }));
  fail(rt.post({ action: 'user.me', token }), 'AUTH_REQUIRED');
  assert.equal(ok(rt.post({ action: 'user.me', token: changed.token })).user.name, 'Riya K Shah');
  ok(rt.post({ action: 'auth.login', email: 'riya.shah@gmail.com', password: 'NewPass123' }));
});

test('forgot password resets with an email code', () => {
  const rt = fresh();
  const s = register(rt);
  const unknown = ok(rt.post({ action: 'auth.forgotStart', email: 'ghost@gmail.com' }));
  assert.ok(unknown.maskedEmail, 'same answer for unknown emails');
  ok(rt.post({ action: 'auth.forgotStart', email: 'riya.shah@gmail.com' }));
  const reset = ok(rt.post({ action: 'auth.forgotVerify', email: 'riya.shah@gmail.com', code: rt.lastCode('riya.shah@gmail.com'), password: 'Another123' }));
  assert.ok(reset.token);
  fail(rt.post({ action: 'user.me', token: s.token }), 'AUTH_REQUIRED');
  fail(rt.post({ action: 'auth.login', email: 'riya.shah@gmail.com', password: 'Secure123' }), 'LOGIN_FAILED');
  ok(rt.post({ action: 'auth.login', email: 'riya.shah@gmail.com', password: 'Another123' }));
});

test('admin: reports, question stats, block and unblock', () => {
  const rt = fresh();
  const admin = register(rt, { name: 'Ansh Patel', email: 'anshpatel4204@gmail.com' });
  const stu = register(rt);
  fail(rt.post({ action: 'admin.overview', token: stu.token }), 'FORBIDDEN');

  const st = ok(rt.post({ action: 'quiz.start', token: stu.token, testId: 'csf-u3' }));
  const answers = Object.fromEntries(BANK.u3.map((q, i) => [q.id, i % 2 ? q.a : (q.a === 'd' ? 'c' : 'd')]));
  ok(rt.post({ action: 'quiz.submit', token: stu.token, attemptToken: st.attempt.token, answers }));

  const ov = ok(rt.post({ action: 'admin.overview', token: admin.token }));
  assert.equal(ov.totals.students, 1);
  assert.equal(ov.totals.attempts, 1);
  assert.equal(ov.totals.attemptsToday, 1);
  assert.equal(ov.perTest.find((t) => t.testId === 'csf-u3').avgPercent, 50);
  assert.equal(ov.subjects[0].code, 'CSF');
  assert.deepEqual(ov.subjects[0].units.map((u) => [u.unit, u.percent]), [[3, 50]]);
  assert.equal(ov.daily.length, 14);

  const list = ok(rt.post({ action: 'admin.students', token: admin.token }));
  assert.equal(list.students.length, 2);
  const detail = ok(rt.post({ action: 'admin.student', token: admin.token, userId: stu.user.id }));
  assert.equal(detail.attempts.length, 1);
  const att = ok(rt.post({ action: 'admin.attempts', token: admin.token }));
  assert.equal(att.attempts[0].email, 'riya.shah@gmail.com');
  const qs = ok(rt.post({ action: 'admin.questions', token: admin.token, testId: 'csf-u3' }));
  assert.equal(qs.questions.length, 50);
  assert.equal(qs.questions[0].correctPercent, 0);
  assert.equal(qs.questions[1].correctPercent, 100);

  ok(rt.post({ action: 'admin.setStatus', token: admin.token, userId: stu.user.id, status: 'blocked' }));
  fail(rt.post({ action: 'user.me', token: stu.token }), 'AUTH_REQUIRED');
  fail(rt.post({ action: 'auth.login', email: 'riya.shah@gmail.com', password: 'Secure123' }), 'ACCOUNT_BLOCKED');
  fail(rt.post({ action: 'admin.setStatus', token: admin.token, userId: admin.user.id, status: 'blocked' }), 'BAD_REQUEST');
  ok(rt.post({ action: 'admin.setStatus', token: admin.token, userId: stu.user.id, status: 'active' }));
  ok(rt.post({ action: 'auth.login', email: 'riya.shah@gmail.com', password: 'Secure123' }));
});

test('multiple subjects: separate catalog entries, stats per subject, coming-soon subjects cannot be started', () => {
  const rt = fresh();
  const QB = rt.context.QUESTION_BANK;
  QB.subjects.push(
    { id: 'eh', code: 'EH', name: 'Ethical Hacking', description: 'Test subject', status: 'live', order: 2, units: { 1: 'Basics' },
      sections: [{ id: 'theory', name: 'Theory', description: '', tests: [{ id: 'eh-u1', set: 'eh/u1', unit: 1, title: 'Unit 1 · Basics', minutes: 30, questions: 2 }] }] },
    { id: 'df', code: 'DF', name: 'Digital Forensics', description: 'Soon', status: 'coming-soon', order: 3, units: {},
      sections: [{ id: 'theory', name: 'Theory', description: '', tests: [{ id: 'df-u1', set: 'df/u1', unit: null, title: 'Soon', minutes: 30, questions: 0 }] }] });
  QB.sets['eh/u1'] = [
    { id: 'eh-u1-q01', unit: 1, q: 'First?', o: { a: '1', b: '2', c: '3', d: '4' }, a: 'a', e: 'Because.' },
    { id: 'eh-u1-q02', unit: 1, q: 'Second?', o: { a: '1', b: '2', c: '3', d: '4' }, a: 'b', e: 'Because.' }];
  const admin = register(rt, { name: 'Ansh Patel', email: 'anshpatel4204@gmail.com' });
  const { token } = register(rt);

  const cat = ok(rt.post({ action: 'quiz.catalog', token }));
  assert.deepEqual(cat.subjects.map((s) => `${s.code}:${s.status}`), ['CSF:live', 'EH:live', 'DF:coming-soon']);
  fail(rt.post({ action: 'quiz.start', token, testId: 'df-u1' }), 'NOT_FOUND');

  const a = ok(rt.post({ action: 'quiz.start', token, testId: 'csf-u1' }));
  ok(rt.post({ action: 'quiz.submit', token, attemptToken: a.attempt.token, answers: Object.fromEntries(BANK.u1.slice(0, 40).map((q) => [q.id, q.a])) }));
  const b = ok(rt.post({ action: 'quiz.start', token, testId: 'eh-u1' }));
  assert.equal(b.attempt.subjectCode, 'EH');
  const r = ok(rt.post({ action: 'quiz.submit', token, attemptToken: b.attempt.token, answers: { 'eh-u1-q01': 'a', 'eh-u1-q02': 'c' } }));
  assert.equal(r.attempt.percent, 50);
  assert.equal(r.attempt.units[0].name, 'Basics');

  const me = ok(rt.post({ action: 'user.me', token }));
  assert.deepEqual(me.stats.subjects.map((s) => [s.code, s.units[0].unit, s.units[0].percent]), [['CSF', 1, 80], ['EH', 1, 50]]);
  assert.deepEqual([me.stats.weakest.subjectCode, me.stats.weakest.unit], ['EH', 1]);

  const ov = ok(rt.post({ action: 'admin.overview', token: admin.token }));
  assert.deepEqual(ov.subjects.map((s) => [s.code, s.attempts]), [['CSF', 1], ['EH', 1], ['DF', 0]]);
  assert.equal(ov.perTest.find((t) => t.testId === 'eh-u1').subjectCode, 'EH');
  const att = ok(rt.post({ action: 'admin.attempts', token: admin.token }));
  assert.deepEqual(att.attempts.map((x) => x.subjectCode), ['EH', 'CSF']);
});
