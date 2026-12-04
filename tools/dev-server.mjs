#!/usr/bin/env node
/**
 * Local development server: serves frontend/ and runs the real backend code in the
 * Apps Script simulator, so the whole site works offline without Google.
 *
 *   node tools/dev-server.mjs [--port 8787] [--seed]
 *
 * Emails (verification codes and announcements) are printed in this terminal instead of being sent.
 * Background announcement sending runs every few seconds here instead of every 10 minutes.
 */
import http from 'node:http';
import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, extname, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRuntime } from './gas-sim/index.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(root, 'frontend');
const args = process.argv.slice(2);
const port = Number(args[args.indexOf('--port') + 1]) || 8787;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' };

const rt = createRuntime({ srcDir: join(root, 'backend', 'src') });
rt.setup();
let mailCount = 0;

// Every live subject's tests with their questions, read from content/<subject>/.
function liveTests() {
  const dir = join(root, 'content');
  const out = [];
  for (const id of readdirSync(dir)) {
    const meta = join(dir, id, 'subject.json'), bankFile = join(dir, id, 'question-bank.json');
    if (id.startsWith('_') || !existsSync(meta) || !existsSync(bankFile)) continue;
    const subject = JSON.parse(readFileSync(meta, 'utf8'));
    if (subject.status === 'coming-soon') continue;
    const bank = JSON.parse(readFileSync(bankFile, 'utf8'));
    for (const sec of subject.sections || []) for (const t of sec.tests || []) out.push({ subject: subject.id, testId: t.id, questions: bank[t.set] || [] });
  }
  return out;
}

function printMails() {
  for (; mailCount < rt.mails.length; mailCount++) {
    const m = rt.mails[mailCount];
    console.log(`\n  [email to ${m.to}] ${m.subject}\n  ${m.body.split('\n').join('\n  ')}\n`);
  }
}

function seed() {
  const tests = liveTests();
  const people = [['Ansh Patel', 'anshpatel4204@gmail.com'], ['Riya Shah', 'riya.shah@gmail.com'], ['Karan Mehta', 'karan.mehta@outlook.com'],
    ['Priya Desai', 'priya.desai@yahoo.com'], ['Dev Joshi', 'dev.joshi@gmail.com'], ['Neha Patel', 'neha.p@icloud.com']];
  const tokens = people.map(([name, email]) => {
    rt.post({ action: 'auth.registerStart', name, email, password: 'Password123' });
    return rt.post({ action: 'auth.registerVerify', email, code: rt.lastCode(email) }).data.token;
  });
  rt.clock.offset = -2 * 86400000; // place demo attempts in the past two days
  const bySubject = {};
  tests.forEach((t) => { (bySubject[t.subject] = bySubject[t.subject] || []).push(t); });
  tokens.slice(1).forEach((token, i) => {
    // everyone practises the first subject; every other student has also started the next ones
    const mine = Object.values(bySubject).flatMap((list, n) => (n === 0 ? list.slice(0, 2 + i) : i % 2 ? list.slice(0, 1 + (i % 3)) : []));
    mine.forEach(({ testId, questions }, j) => {
      const st = rt.post({ action: 'quiz.start', token, testId }).data;
      const skill = 0.45 + ((i * 7 + j * 3) % 10) / 20;
      const answers = Object.fromEntries(questions.map((q, k) => [q.id, ((k * 13 + i * 5 + j) % 100) / 100 < skill ? q.a : (q.a === 'a' ? 'c' : 'a')]));
      rt.advance(60 * 1000 * (18 + ((i * 7 + j * 11) % 35))); // time spent on the test
      rt.post({ action: 'quiz.submit', token, attemptToken: st.attempt.token, answers });
      rt.advance(60 * 60 * 1000); // gap before the next attempt
    });
  });
  rt.clock.offset = 0;
  mailCount = rt.mails.length;
  console.log('Seeded demo data. Every demo account uses the password: Password123');
}
// Stand-in for the private Google Drive folder that holds the study PDFs: every content/<id>/<studyPdf> on disk.
(() => {
  const files = {};
  const dir = join(root, 'content');
  for (const id of readdirSync(dir)) {
    const meta = join(dir, id, 'subject.json');
    if (!existsSync(meta)) continue;
    const { studyPdf } = JSON.parse(readFileSync(meta, 'utf8'));
    if (studyPdf && existsSync(join(dir, id, studyPdf))) files[studyPdf] = readFileSync(join(dir, id, studyPdf));
  }
  rt.drive.addFolder(rt.context.CONFIG.STUDY.FOLDER_NAME, files);
  console.log(`  Study PDFs available locally: ${Object.keys(files).join(', ') || 'none (run tools/build-study-pdfs.py)'}`);
})();

if (args.includes('--seed')) seed();

// Stand-in for the Apps Script time-driven trigger that sends announcement emails.
setInterval(() => {
  if (!rt.triggers.length) return;
  rt.runTriggers();
  printMails();
}, 3000);

const server = http.createServer((req, res) => {
  const u = new URL(req.url, `http://localhost:${port}`);
  if (u.pathname === '/api' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const out = rt.post(body);
      printMails();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
    });
    return;
  }
  if (u.pathname === '/__dev/last-code') {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end(rt.lastCode(u.searchParams.get('to')) || '');
    return;
  }
  if (u.pathname === '/assets/js/config.js') {
    const src = readFileSync(join(WEB, 'assets', 'js', 'config.js'), 'utf8').replace(/API_URL:\s*'[^']*'/, "API_URL: '/api'");
    res.writeHead(200, { 'Content-Type': 'text/javascript' });
    res.end(src);
    return;
  }
  let file = normalize(join(WEB, decodeURIComponent(u.pathname)));
  if (!file.startsWith(WEB)) { res.writeHead(403); res.end(); return; }
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) { res.writeHead(404); res.end('Not found'); return; }
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
  res.end(readFileSync(file));
});

server.listen(port, () => console.log(`MCA Cyber Practice Portal running at http://localhost:${port}`));
