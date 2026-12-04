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
const EH_BANK = JSON.parse(readFileSync(join(root, 'content', 'eh', 'question-bank.json'), 'utf8'));
const EH_META = JSON.parse(readFileSync(join(root, 'content', 'eh', 'subject.json'), 'utf8'));
const DF_BANK = JSON.parse(readFileSync(join(root, 'content', 'df', 'question-bank.json'), 'utf8'));
const DF_META = JSON.parse(readFileSync(join(root, 'content', 'df', 'subject.json'), 'utf8'));
const DAY = 86400000;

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

test('setup creates the six sheets, is safe to re-run and upgrades empty old layouts', () => {
  const rt = fresh();
  assert.deepEqual(rt.ss.getSheets().map((s) => s.getName()), ['Users', 'Attempts', 'Answers', 'AuditLog', 'Announcements', 'Outbox']);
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
  assert.deepEqual(cat.subjects.map((x) => x.code), ['CSF', 'EH', 'DF']);
  assert.equal(cat.subjects[0].isNew, false, 'CSF has no addedOn date');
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
    { id: 'pr', code: 'PR', name: 'Practicals', description: 'Soon', status: 'coming-soon', order: 4, units: {},
      sections: [{ id: 'theory', name: 'Theory', description: '', tests: [{ id: 'pr-u1', set: 'pr/u1', unit: null, title: 'Soon', minutes: 30, questions: 0 }] }] });
  const admin = register(rt, { name: 'Ansh Patel', email: 'anshpatel4204@gmail.com' });
  const { token } = register(rt);

  const cat = ok(rt.post({ action: 'quiz.catalog', token }));
  assert.deepEqual(cat.subjects.map((s) => `${s.code}:${s.status}`), ['CSF:live', 'EH:live', 'DF:live', 'PR:coming-soon']);
  fail(rt.post({ action: 'quiz.start', token, testId: 'pr-u1' }), 'NOT_FOUND');

  const a = ok(rt.post({ action: 'quiz.start', token, testId: 'csf-u1' }));
  ok(rt.post({ action: 'quiz.submit', token, attemptToken: a.attempt.token, answers: Object.fromEntries(BANK.u1.slice(0, 40).map((q) => [q.id, q.a])) }));
  const b = ok(rt.post({ action: 'quiz.start', token, testId: 'eh-u1' }));
  assert.equal(b.attempt.subjectCode, 'EH');
  const r = ok(rt.post({ action: 'quiz.submit', token, attemptToken: b.attempt.token, answers: Object.fromEntries(EH_BANK.u1.slice(0, 25).map((q) => [q.id, q.a])) }));
  assert.equal(r.attempt.percent, 50);
  assert.equal(r.attempt.units[0].name, 'Foundations & Legal Framework');

  const me = ok(rt.post({ action: 'user.me', token }));
  assert.deepEqual(me.stats.subjects.map((s) => [s.code, s.units[0].unit, s.units[0].percent]), [['CSF', 1, 80], ['EH', 1, 50]]);
  assert.deepEqual([me.stats.weakest.subjectCode, me.stats.weakest.unit], ['EH', 1]);

  const ov = ok(rt.post({ action: 'admin.overview', token: admin.token }));
  assert.deepEqual(ov.subjects.map((s) => [s.code, s.attempts]), [['CSF', 1], ['EH', 1], ['DF', 0], ['PR', 0]]);
  assert.equal(ov.perTest.find((t) => t.testId === 'eh-u1').subjectCode, 'EH');
  assert.equal(ov.perTest.filter((t) => t.subjectCode === 'EH').length, 6);
  const att = ok(rt.post({ action: 'admin.attempts', token: admin.token }));
  assert.deepEqual(att.attempts.map((x) => x.subjectCode), ['EH', 'CSF']);
  const qs = ok(rt.post({ action: 'admin.questions', token: admin.token, testId: 'eh-mock' }));
  assert.equal(qs.questions.length, 50);
});

test('EH: real question bank, 6 tests, mock covers all 5 units, "New" for 14 days after addedOn', () => {
  const rt = fresh();
  // put the clock one day after the subject's addedOn date
  rt.clock.offset = new Date(`${EH_META.addedOn}T00:00:00`).getTime() + DAY - Date.now();
  const { token } = register(rt);
  const cat = ok(rt.post({ action: 'quiz.catalog', token }));
  const eh = cat.subjects.find((x) => x.id === 'eh');
  assert.equal(eh.name, 'Ethical Hacking & Penetration Testing');
  assert.equal(eh.isNew, true);
  assert.equal(eh.addedOn, EH_META.addedOn);
  assert.deepEqual(eh.sections[0].tests.map((t) => [t.id, t.questions]),
    [['eh-u1', 50], ['eh-u2', 50], ['eh-u3', 50], ['eh-u4', 50], ['eh-u5', 50], ['eh-mock', 50]]);

  const st = ok(rt.post({ action: 'quiz.start', token, testId: 'eh-mock' }));
  assert.ok(st.questions.every((q) => q.a === undefined && q.e === undefined));
  const answers = Object.fromEntries(EH_BANK.mock.map((q) => [q.id, q.unit === 4 ? 'z' : q.a]));
  const res = ok(rt.post({ action: 'quiz.submit', token, attemptToken: st.attempt.token, answers }));
  assert.equal(res.attempt.score, 40);
  assert.deepEqual(res.attempt.units.map((u) => [u.unit, u.correct, u.total]), [[1, 10, 10], [2, 10, 10], [3, 10, 10], [4, 0, 10], [5, 10, 10]]);
  assert.equal(res.attempt.units[3].name, 'Web Application Pentesting');
  assert.equal(rt.sheet('Attempts')[0].Subject, 'eh');

  rt.advance(14 * DAY);
  const again = ok(rt.post({ action: 'auth.login', email: 'riya.shah@gmail.com', password: 'Secure123' }));
  assert.equal(ok(rt.post({ action: 'quiz.catalog', token: again.token })).subjects.find((x) => x.id === 'eh').isNew, false);
});

test('DF: real question bank, 6 tests, mock covers all 5 units, unit names, "New" badge and announcement draft', () => {
  const rt = fresh();
  rt.clock.offset = new Date(`${DF_META.addedOn}T00:00:00`).getTime() + DAY - Date.now();
  const admin = register(rt, { name: 'Ansh Patel', email: 'anshpatel4204@gmail.com' });
  const { token } = register(rt);
  const df = ok(rt.post({ action: 'quiz.catalog', token })).subjects.find((x) => x.id === 'df');
  assert.equal(df.name, 'Digital Forensics & Incident Response');
  assert.equal(df.status, 'live');
  assert.equal(df.isNew, true);
  assert.deepEqual(df.sections[0].tests.map((t) => [t.id, t.questions]),
    [['df-u1', 50], ['df-u2', 50], ['df-u3', 50], ['df-u4', 50], ['df-u5', 50], ['df-mock', 50]]);

  const st = ok(rt.post({ action: 'quiz.start', token, testId: 'df-mock' }));
  assert.equal(st.attempt.subjectCode, 'DF');
  assert.ok(st.questions.every((q) => q.a === undefined && q.e === undefined));
  const answers = Object.fromEntries(DF_BANK.mock.map((q) => [q.id, q.unit === 2 ? 'z' : q.a]));
  const res = ok(rt.post({ action: 'quiz.submit', token, attemptToken: st.attempt.token, answers }));
  assert.equal(res.attempt.score, 40);
  assert.deepEqual(res.attempt.units.map((u) => [u.unit, u.correct, u.total]), [[1, 10, 10], [2, 0, 10], [3, 10, 10], [4, 10, 10], [5, 10, 10]]);
  assert.deepEqual(res.attempt.units.map((u) => u.name), ['Foundations of Digital Forensics', 'Evidence Acquisition & Data Recovery',
    'Windows & Linux Forensics', 'Network Forensics & Log Analysis', 'Incident Response & Forensic Reporting']);
  assert.equal(rt.sheet('Attempts')[0].Subject, 'df');

  const draft = ok(rt.post({ action: 'admin.announcements', token: admin.token })).drafts.find((d) => d.subjectId === 'df');
  assert.equal(draft.isNew, true);
  assert.equal(draft.announced, false);
  assert.match(draft.title, /Digital Forensics & Incident Response/);
  assert.match(draft.message, /300 MCQs in total/);
  assert.match(draft.message, /DF MCQ Book .* or as a PDF/);
});

test('study book: login only, every test of a subject with answers and explanations, counted for the admin', () => {
  const rt = fresh();
  const admin = register(rt, { name: 'Ansh Patel', email: 'anshpatel4204@gmail.com' });
  const { token } = register(rt);
  fail(rt.post({ action: 'study.book', subjectId: 'eh' }), 'AUTH_REQUIRED');
  fail(rt.post({ action: 'study.book', token, subjectId: 'zz' }), 'NOT_FOUND');
  const b = ok(rt.post({ action: 'study.book', token, subjectId: 'eh' }));
  assert.deepEqual([b.subject.code, b.subject.pdf], ['EH', 'EH_MCQ_Book.pdf']);
  assert.deepEqual(b.tests.map((t) => [t.id, t.questions.length]),
    [['eh-u1', 50], ['eh-u2', 50], ['eh-u3', 50], ['eh-u4', 50], ['eh-u5', 50], ['eh-mock', 50]]);
  const q = b.tests[0].questions[0];
  assert.equal(q.id, EH_BANK.u1[0].id);
  assert.equal(q.a, EH_BANK.u1[0].a);
  assert.equal(q.e, EH_BANK.u1[0].e);
  ok(rt.post({ action: 'study.book', token, subjectId: 'df' }));
  const cat = ok(rt.post({ action: 'quiz.catalog', token }));
  assert.deepEqual(cat.subjects.map((x) => x.hasStudyPdf), [true, true, true]);
  const ov = ok(rt.post({ action: 'admin.overview', token: admin.token }));
  assert.deepEqual(ov.subjects.map((x) => [x.code, x.studyReads, x.studyDownloads]), [['CSF', 0, 0], ['EH', 1, 0], ['DF', 1, 0]]);
});

test('study PDF: served from the private Drive folder to logged-in students, audited and rate limited', () => {
  const rt = fresh();
  const admin = register(rt, { name: 'Ansh Patel', email: 'anshpatel4204@gmail.com' });
  const { token, user } = register(rt);
  fail(rt.post({ action: 'study.pdf', subjectId: 'eh' }), 'AUTH_REQUIRED');
  fail(rt.post({ action: 'study.pdf', token, subjectId: 'eh' }), 'STUDY_NOT_READY', 'no Drive folder yet');

  const pdfBytes = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from([0xff, 0xd8, 0x80, 0x00]), Buffer.from('\n%%EOF')]);
  const folder = rt.drive.addFolder('MCA Cyber Practice Portal - Study PDFs', { 'EH_MCQ_Book.pdf': pdfBytes });
  fail(rt.post({ action: 'study.pdf', token, subjectId: 'df' }), 'STUDY_NOT_READY', 'DF file not uploaded');
  const r = ok(rt.post({ action: 'study.pdf', token, subjectId: 'eh' }));
  assert.equal(r.name, 'EH_MCQ_Book.pdf');
  assert.equal(r.mime, 'application/pdf');
  assert.equal(r.size, pdfBytes.length);
  assert.ok(Buffer.from(r.data, 'base64').equals(pdfBytes), 'bytes survive the base64 round trip, including bytes above 127');

  // the folder is remembered by id: renaming it keeps downloads working
  folder.name = 'Renamed by the owner';
  ok(rt.post({ action: 'study.pdf', token, subjectId: 'eh' }));
  // a trashed folder is not used
  folder.trashed = true;
  fail(rt.post({ action: 'study.pdf', token, subjectId: 'eh' }), 'STUDY_NOT_READY');
  rt.drive.addFolder('MCA Cyber Practice Portal - Study PDFs', { 'EH_MCQ_Book.pdf': pdfBytes, 'DF_MCQ_Book.pdf': pdfBytes });
  ok(rt.post({ action: 'study.pdf', token, subjectId: 'df' }));

  const audits = rt.sheet('AuditLog').filter((x) => x.Event === 'STUDY_DOWNLOAD');
  assert.deepEqual(audits.map((x) => [x.Email, x.Detail]), [[user.email, 'EH · EH_MCQ_Book.pdf'], [user.email, 'EH · EH_MCQ_Book.pdf'], [user.email, 'DF · DF_MCQ_Book.pdf']]);
  const ov = ok(rt.post({ action: 'admin.overview', token: admin.token }));
  assert.deepEqual(ov.subjects.map((x) => [x.code, x.studyDownloads]), [['CSF', 0], ['EH', 2], ['DF', 1]]);

  // 6 requests so far (failed ones count too, so nobody can hammer Drive); 4 more reach the limit of 10
  for (let i = 0; i < 4; i++) ok(rt.post({ action: 'study.pdf', token, subjectId: 'eh' }));
  fail(rt.post({ action: 'study.pdf', token, subjectId: 'eh' }), 'RATE_LIMITED', '10 requests per 10 minutes');
  rt.advance(11 * 60000);
  ok(rt.post({ action: 'study.pdf', token, subjectId: 'eh' }));
});

test('email updates: on by default, can be switched off and on, old rows without a value count as on', () => {
  const rt = fresh();
  const s = register(rt);
  assert.equal(s.user.emailUpdates, true);
  assert.equal(rt.sheet('Users')[0].EmailUpdates, 'on');
  const off = ok(rt.post({ action: 'user.updatePreferences', token: s.token, emailUpdates: false }));
  assert.equal(off.user.emailUpdates, false);
  assert.equal(rt.sheet('Users')[0].EmailUpdates, 'off');
  assert.equal(ok(rt.post({ action: 'user.me', token: s.token })).user.emailUpdates, false);
  fail(rt.post({ action: 'user.updatePreferences', token: s.token, emailUpdates: 'yes' }), 'BAD_REQUEST');
  fail(rt.post({ action: 'user.updatePreferences', emailUpdates: true }), 'AUTH_REQUIRED');
  ok(rt.post({ action: 'user.updatePreferences', token: s.token, emailUpdates: true }));
  // accounts created before this column existed have an empty cell
  rt.ss.getSheetByName('Users').data[1][13] = '';
  assert.equal(ok(rt.post({ action: 'user.me', token: s.token })).user.emailUpdates, true);
  assert.equal(rt.sheet('AuditLog').filter((x) => /^EMAIL_UPDATES_/.test(x.Event)).length, 2);
});

test('setup adds new columns to a sheet that already has data (EmailUpdates), keeping every row', () => {
  const rt = fresh();
  const users = rt.ss.getSheetByName('Users');
  register(rt);
  // simulate the live sheet from the previous version: 13 columns, no EmailUpdates, plus a second student
  users.data[0] = users.data[0].slice(0, 13);
  users.data[1] = users.data[1].slice(0, 13);
  const extra = [...users.data[1]]; extra[0] = 'u_old2'; extra[1] = 'Old Student'; extra[2] = 'old@gmail.com'; extra[3] = 'old@gmail.com';
  users.data.push(extra);
  rt.ss.deleteSheet(rt.ss.getSheetByName('Outbox'));
  rt.ss.deleteSheet(rt.ss.getSheetByName('Announcements'));
  const admin = register(rt, { name: 'Ansh Patel', email: 'anshpatel4204@gmail.com' });
  fail(rt.post({ action: 'admin.announcements', token: admin.token }), 'SERVER_ERROR');
  rt.setup();
  assert.equal(users.data[0][13], 'EmailUpdates');
  const rows = rt.sheet('Users');
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => r.Name), ['Riya Shah', 'Old Student', 'Ansh Patel']);
  assert.ok(!rows[1].EmailUpdates, 'old rows keep an empty cell');
  const st = ok(rt.post({ action: 'admin.announcements', token: admin.token }));
  assert.equal(st.audience.recipients, 3, 'blank = emails on');
  assert.ok(rt.ss.getSheetByName('Announcements') && rt.ss.getSheetByName('Outbox'));
});

function announceSetup() {
  const rt = fresh();
  const admin = register(rt, { name: 'Ansh Patel', email: 'anshpatel4204@gmail.com' });
  const people = [['Riya Shah', 'riya.shah@gmail.com'], ['Karan Mehta', 'karan@outlook.com'], ['Priya Desai', 'priya@yahoo.com'],
    ['Dev Joshi', 'dev.joshi@gmail.com'], ['Neha Patel', 'neha@icloud.com'], ['Off Person', 'off.person@gmail.com'], ['Blocked One', 'blocked@gmail.com']];
  const s = Object.fromEntries(people.map(([name, email]) => [email, register(rt, { name, email })]));
  ok(rt.post({ action: 'user.updatePreferences', token: s['off.person@gmail.com'].token, emailUpdates: false }));
  ok(rt.post({ action: 'admin.setStatus', token: admin.token, userId: s['blocked@gmail.com'].user.id, status: 'blocked' }));
  return { rt, admin, s, codesSent: rt.mails.length };
}

test('announcements: admin only, EH draft, test email, background sending within the daily limit', () => {
  const { rt, admin, s, codesSent } = announceSetup();
  fail(rt.post({ action: 'admin.announcements', token: s['riya.shah@gmail.com'].token }), 'FORBIDDEN');
  fail(rt.post({ action: 'admin.announce', token: s['riya.shah@gmail.com'].token, title: 'Hello there', message: 'A message for all.' }), 'FORBIDDEN');

  const st = ok(rt.post({ action: 'admin.announcements', token: admin.token }));
  assert.deepEqual(st.audience, { recipients: 6, optedOut: 1, blocked: 1 }, 'admin + 5 students; one opted out; one blocked');
  assert.equal(st.quota.reserve, 20);
  const draft = st.drafts.find((d) => d.subjectId === 'eh');
  assert.equal(draft.topic, 'subject:eh');
  assert.equal(draft.announced, false);
  assert.match(draft.title, /Ethical Hacking & Penetration Testing/);
  assert.match(draft.message, /300 MCQs in total/);
  assert.match(draft.message, /Full Mock Test · All 5 Units \(50 MCQs\)/);

  // test email goes to the admin only
  const test1 = ok(rt.post({ action: 'admin.announceTest', token: admin.token, title: draft.title, message: draft.message }));
  assert.equal(test1.to, 'anshpatel4204@gmail.com');
  assert.equal(rt.mails.length, codesSent + 1);
  assert.equal(rt.mails.at(-1).to, 'anshpatel4204@gmail.com');
  fail(rt.post({ action: 'admin.announceTest', token: admin.token, title: 'x', message: draft.message }), 'BAD_REQUEST');
  fail(rt.post({ action: 'admin.announceTest', token: admin.token, title: draft.title, message: 'short' }), 'BAD_REQUEST');

  // queue: nothing is sent during the request, a trigger is installed
  rt.setQuota(23); // only 3 can go out today because 20 are kept for sign-up codes
  const before = rt.mails.length;
  const q = ok(rt.post({ action: 'admin.announce', token: admin.token, topic: draft.topic, title: draft.title, message: draft.message }));
  assert.equal(q.announcement.recipients, 6);
  assert.equal(rt.mails.length, before);
  assert.equal(rt.triggers.length, 1);
  assert.equal(rt.triggers[0].getHandlerFunction(), 'processOutbox');
  assert.equal(rt.triggers[0].everyMinutes, 10);
  assert.equal(rt.sheet('Outbox').length, 6);
  assert.ok(!rt.sheet('Outbox').some((o) => o.Email === 'off.person@gmail.com' || o.Email === 'blocked@gmail.com'));

  rt.runTriggers();
  assert.equal(rt.mails.length, before + 3);
  assert.equal(rt.quota, 20, 'the reserve for sign-up codes is never used');
  let list = ok(rt.post({ action: 'admin.announcements', token: admin.token })).announcements;
  assert.deepEqual([list[0].status, list[0].sent, list[0].waiting], ['sending', 3, 3]);
  rt.runTriggers(); // still no quota left: nothing more is sent
  assert.equal(rt.mails.length, before + 3);

  // a student switches emails off before their turn: they are skipped
  const waitingEmails = rt.sheet('Outbox').filter((o) => o.Status === 'queued').map((o) => o.Email);
  const optOut = Object.values(s).find((x) => x.user.email === waitingEmails[0]);
  ok(rt.post({ action: 'user.updatePreferences', token: optOut.token, emailUpdates: false }));

  rt.setQuota(100); // next day
  rt.runTriggers();
  assert.equal(rt.mails.length, before + 5);
  list = ok(rt.post({ action: 'admin.announcements', token: admin.token })).announcements;
  assert.deepEqual([list[0].status, list[0].sent, list[0].skipped, list[0].waiting], ['done', 5, 1, 0]);
  assert.ok(list[0].finishedAt);
  assert.equal(rt.triggers.length, 0, 'trigger removes itself when the outbox is empty');

  // every recipient got exactly one email
  const sentTo = rt.mails.slice(before).map((m) => m.to);
  assert.equal(new Set(sentTo).size, sentTo.length);
  assert.ok(sentTo.includes('anshpatel4204@gmail.com'));
  assert.ok(!sentTo.includes('off.person@gmail.com') && !sentTo.includes('blocked@gmail.com') && !sentTo.includes(optOut.user.email));

  const st2 = ok(rt.post({ action: 'admin.announcements', token: admin.token }));
  assert.equal(st2.drafts.find((d) => d.subjectId === 'eh').announced, true);
  fail(rt.post({ action: 'admin.announce', token: admin.token, topic: 'subject:eh', title: draft.title, message: draft.message }), 'ALREADY_ANNOUNCED');
  assert.ok(rt.sheet('AuditLog').some((x) => x.Event === 'ANNOUNCEMENT_QUEUED'));
});

test('announcements: one at a time, cancel stops the rest, unknown topics rejected', () => {
  const { rt, admin } = announceSetup();
  fail(rt.post({ action: 'admin.announce', token: admin.token, topic: 'subject:zz', title: 'Hello there', message: 'A message for everyone.' }), 'BAD_REQUEST');
  rt.setQuota(22);
  const a = ok(rt.post({ action: 'admin.announce', token: admin.token, topic: '', title: 'Exam tips', message: 'Revise Unit 3 tonight.' }));
  fail(rt.post({ action: 'admin.announce', token: admin.token, topic: '', title: 'Another one', message: 'Second message here.' }), 'ANNOUNCEMENT_RUNNING');
  rt.runTriggers();
  const before = rt.mails.length;
  const c = ok(rt.post({ action: 'admin.announceCancel', token: admin.token, id: a.announcement.id }));
  assert.equal(c.cancelled, 4);
  assert.equal(rt.triggers.length, 0);
  rt.setQuota(100);
  rt.runTriggers();
  assert.equal(rt.mails.length, before, 'nothing is sent after cancelling');
  const list = ok(rt.post({ action: 'admin.announcements', token: admin.token })).announcements;
  assert.deepEqual([list[0].status, list[0].sent, list[0].waiting], ['cancelled', 2, 0]);
  fail(rt.post({ action: 'admin.announceCancel', token: admin.token, id: a.announcement.id }), 'BAD_REQUEST');
  // general messages can be sent again later
  ok(rt.post({ action: 'admin.announce', token: admin.token, topic: '', title: 'Exam tips', message: 'Revise Unit 3 tonight.' }));
});

test('announcement email: personal greeting, escaped HTML, portal link and opt-out line', () => {
  const { rt, admin } = announceSetup();
  rt.setQuota(100);
  ok(rt.post({ action: 'admin.announce', token: admin.token, topic: '', title: 'Tips <b>now</b>',
    message: 'Line one & <script>alert(1)</script>\n\nSecond paragraph.' }));
  rt.runTriggers();
  const m = rt.mails.find((x) => x.to === 'riya.shah@gmail.com' && x.subject === 'Tips <b>now</b>');
  assert.ok(m);
  assert.equal(m.name, 'MCA Cyber Practice Portal');
  assert.match(m.htmlBody, /Hi Riya,/);
  assert.ok(!m.htmlBody.includes('<script>'));
  assert.match(m.htmlBody, /Line one &amp; &lt;script&gt;/);
  assert.match(m.htmlBody, /href="https:\/\/anshpatel4204\.github\.io\/cyberSecurity_Quiz\/dashboard\.html"/);
  assert.match(m.htmlBody, /Email me when new subjects are added/);
  assert.match(m.body, /Open the portal: https:\/\/anshpatel4204\.github\.io\/cyberSecurity_Quiz\/dashboard\.html/);
  assert.match(m.body, /Profile page/);
});
