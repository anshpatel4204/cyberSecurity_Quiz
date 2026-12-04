#!/usr/bin/env node
/**
 * Builds the Apps Script backend from the subject content:
 *
 *   content/<subject>/subject.json        subject, units, sections and tests
 *   content/<subject>/question-bank.json  question sets referenced by the tests
 *
 *   -> backend/src/QuestionBank.gs   catalog + all questions (validated)
 *   -> dist/apps-script/Code.gs      ONE paste-ready file: all backend modules + QuestionBank
 *
 * Usage: node tools/build-backend.mjs
 * To add a subject: copy docs/subject-template/ to content/<id>/, fill it in, run this script.
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, copyFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CONTENT = join(root, 'content');
const SRC = join(root, 'backend', 'src');
const DIST = join(root, 'dist', 'apps-script');
const ORDER = ['Config', 'Errors', 'Util', 'Security', 'Db', 'Validate', 'Mail', 'Auth', 'Quiz', 'Study', 'Users', 'Notify', 'Admin', 'Main', 'Setup'];
const LETTERS = ['a', 'b', 'c', 'd'];

const errors = [];
const warnings = [];
const fail = (msg) => errors.push(msg);

function readJson(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch (e) { fail(`${file}: ${e.message}`); return null; }
}

const subjects = [];
const sets = {};
const testIds = new Set();
const questionIds = new Set();

const folders = existsSync(CONTENT) ? readdirSync(CONTENT).filter((d) => !d.startsWith('_') && statSync(join(CONTENT, d)).isDirectory()) : [];
for (const folder of folders) {
  const metaFile = join(CONTENT, folder, 'subject.json');
  if (!existsSync(metaFile)) { warnings.push(`content/${folder}: no subject.json, skipped`); continue; }
  const s = readJson(metaFile);
  if (!s) continue;
  const where = `content/${folder}/subject.json`;
  if (!/^[a-z][a-z0-9]{1,15}$/.test(s.id || '')) fail(`${where}: id must be short lowercase letters/digits`);
  if (s.id !== folder) fail(`${where}: id "${s.id}" must match the folder name "${folder}"`);
  if (subjects.some((x) => x.id === s.id)) fail(`${where}: duplicate subject id ${s.id}`);
  for (const k of ['code', 'name', 'description']) if (!s[k]) fail(`${where}: missing "${k}"`);
  s.status = s.status || 'live';
  if (!['live', 'coming-soon'].includes(s.status)) fail(`${where}: status must be "live" or "coming-soon"`);
  s.order = Number.isFinite(s.order) ? s.order : 99;
  if (s.studyPdf !== undefined && (typeof s.studyPdf !== 'string' || !/^[\w.-]+\.pdf$/i.test(s.studyPdf))) {
    fail(`${where}: studyPdf must be a PDF file name such as "EH_MCQ_Book.pdf"`);
  }
  if (s.addedOn !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(s.addedOn) || Number.isNaN(Date.parse(s.addedOn)))) {
    fail(`${where}: addedOn must be a date like "2026-12-03"`);
  }
  s.units = s.units || {};
  s.sections = s.sections || [];

  const bank = s.status === 'live' ? readJson(join(CONTENT, folder, 'question-bank.json')) || {} : {};
  if (s.status === 'live' && !s.sections.some((sec) => (sec.tests || []).length)) fail(`${where}: a live subject needs at least one test`);

  const usedSets = new Set();
  for (const sec of s.sections) {
    if (!sec.id || !sec.name) fail(`${where}: every section needs "id" and "name"`);
    sec.tests = sec.tests || [];
    for (const t of sec.tests) {
      const tw = `${where} test ${t.id}`;
      if (!t.id || !t.id.startsWith(`${s.id}-`)) fail(`${tw}: test id must start with "${s.id}-"`);
      if (testIds.has(t.id)) fail(`${tw}: duplicate test id`);
      testIds.add(t.id);
      if (!t.title) fail(`${tw}: missing title`);
      if (!(t.minutes >= 1 && t.minutes <= 240)) fail(`${tw}: minutes must be 1-240`);
      if (t.unit !== null && t.unit !== undefined && !s.units[t.unit]) fail(`${tw}: unit ${t.unit} is not listed in "units"`);
      if (!Array.isArray(bank[t.set]) || !bank[t.set].length) fail(`${tw}: question set "${t.set}" is missing or empty`);
      usedSets.add(t.set);
      t.unit = t.unit ?? null;
      t.questions = Array.isArray(bank[t.set]) ? bank[t.set].length : 0;
      t.set = `${s.id}/${t.set}`;
    }
  }

  for (const [setName, questions] of Object.entries(bank)) {
    if (!usedSets.has(setName)) { warnings.push(`content/${folder}: set "${setName}" is not used by any test`); continue; }
    questions.forEach((q, i) => {
      const qw = `content/${folder}/question-bank.json ${setName}[${i}]`;
      if (!q.id || !q.id.startsWith(`${s.id}-`)) fail(`${qw}: id must start with "${s.id}-"`);
      if (questionIds.has(q.id)) fail(`${qw}: duplicate question id ${q.id}`);
      questionIds.add(q.id);
      if (!s.units[q.unit]) fail(`${qw}: unit ${q.unit} is not listed in subject units`);
      if (!q.q || !q.e) fail(`${qw}: missing question text or explanation`);
      for (const k of LETTERS) if (!q.o?.[k]) fail(`${qw}: missing option ${k}`);
      if (!LETTERS.includes(q.a)) fail(`${qw}: answer must be a, b, c or d`);
      if (new Set(LETTERS.map((k) => q.o?.[k])).size !== 4) fail(`${qw}: options must be different`);
    });
    sets[`${s.id}/${setName}`] = questions;
  }
  subjects.push(s);
}

if (!subjects.some((s) => s.status === 'live')) fail('No live subject found in content/. See docs/subject-template/.');
warnings.forEach((w) => console.warn(`warning: ${w}`));
if (errors.length) {
  console.error(`\n${errors.length} problem(s) found:\n - ${errors.join('\n - ')}`);
  process.exit(1);
}
subjects.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));

// One question per line keeps the file readable in the Apps Script editor.
const setLines = Object.entries(sets)
  .map(([name, qs]) => `    ${JSON.stringify(name)}: [\n${qs.map((q) => `      ${JSON.stringify(q)}`).join(',\n')}\n    ]`)
  .join(',\n');
const bankJs =
  '/**\n * QuestionBank: GENERATED by tools/build-backend.mjs from content/<subject>/.\n' +
  ' * Do not edit by hand. Contains the answer key: keep it out of the public repository.\n */\n' +
  'var QUESTION_BANK = {\n' +
  `  generatedAt: ${JSON.stringify(new Date().toISOString())},\n` +
  `  subjects: ${JSON.stringify(subjects, null, 2).replace(/\n/g, '\n  ')},\n` +
  `  sets: {\n${setLines}\n  }\n};\n`;
writeFileSync(join(SRC, 'QuestionBank.gs'), bankJs);

const present = readdirSync(SRC).filter((f) => f.endsWith('.gs') && f !== 'QuestionBank.gs').map((f) => f.slice(0, -3));
const missing = ORDER.filter((n) => !present.includes(n));
const extra = present.filter((n) => !ORDER.includes(n));
if (missing.length || extra.length) throw new Error(`Update ORDER in build-backend.mjs. Missing: ${missing} Extra: ${extra}`);

mkdirSync(DIST, { recursive: true });
const banner = '/**\n * MCA Cyber Practice Portal backend: ONE file containing all of backend/src plus the question bank.\n' +
  ' * Generated by tools/build-backend.mjs. Paste it into Code.gs in the Apps Script editor (replace everything).\n */\n\n';
const modules = ORDER.map((n) => `// ===== ${n}.gs =====\n` + readFileSync(join(SRC, `${n}.gs`), 'utf8').trim());
const code = banner + [...modules, '// ===== QuestionBank.gs =====\n' + bankJs.trim()].join('\n\n') + '\n';
writeFileSync(join(DIST, 'Code.gs'), code);
copyFileSync(join(root, 'backend', 'appsscript.json'), join(DIST, 'appsscript.json'));

for (const s of subjects) {
  const tests = s.sections.flatMap((sec) => sec.tests);
  console.log(`  ${s.code.padEnd(6)} ${s.status.padEnd(11)} ${tests.length} tests, ${tests.reduce((n, t) => n + t.questions, 0)} questions`);
}
console.log(`Built ${questionIds.size} questions -> dist/apps-script/Code.gs (${Math.round(code.length / 1024)} KB, single file)`);
