# MCA Cyber Practice Portal

A practice portal for **MCA Semester 3 cybersecurity subjects**. Students register once, log in with a password,
read each subject's **MCQ Book** (all questions with answers, online or as a PDF), take unit-wise MCQ tests and full mock
tests, and track their progress. An admin panel shows every
student's results, with an export to Excel, and can email students when a new subject goes live.

| Subject | Status |
|---|---|
| Cybersecurity Fundamentals & Network Security (CSF) | Live: Theory · Unit 1–5 + Full Mock (300 MCQs) |
| Ethical Hacking & Penetration Testing (EH) | Live: Theory · Unit 1–5 + Full Mock (300 MCQs) |
| Digital Forensics & Incident Response (DF) | Live: Theory · Unit 1–5 + Full Mock (300 MCQs) |

**Live site:** https://anshpatel4204.github.io/cyberSecurity_Quiz/

## Features

| For students | For the admin |
|---|---|
| One-time registration with an email code, then email + password login | Overview: students, attempts, subjects, class average per unit, daily activity |
| Dashboard → subject → section (Theory, later Practical) → tests | Students: search, full history per student, block/unblock |
| 60-minute timer, question palette, mark for review, keyboard shortcuts | Attempts: filter by subject, test, date and student; **Export to Excel (CSV)** |
| Progress survives a page refresh; auto-submit at zero | Questions: hardest questions first, with which options students picked |
| Result with unit-wise score and full answer review with explanations | Google Sheet stays the database (Users, Attempts, Answers, AuditLog, Announcements, Outbox) |
| Profile: edit name, change password, unit strength per subject, full history | **Announcements**: email students about a new subject (test email first, background sending within the Gmail limit, cancel) |
| "New" badge and dashboard banner for a newly added subject | |
| Email updates switch on the Profile page (announcement emails on/off) | |
| **MCQ Book** per subject: read online (tabs per test, search, *Hide answers* self-check) or download the PDF | MCQ Book reads and PDF downloads per subject on the Overview |
| Options are shuffled in every attempt, so students learn the answer, not its letter | |

## Architecture

```
Browser (GitHub Pages)                         Google Apps Script web app            Google Sheet
frontend/*.html + ES modules   ── HTTPS POST ──►  backend (one Code.gs)  ── read/write ──►  Users · Attempts · Answers
(no build step, no frameworks)   JSON actions     auth, quiz, study, admin, notify       AuditLog · Announcements · Outbox
                                                          ▲        │
                              content/<subject>/  ── tools/build-backend.mjs   └─ time-driven trigger sends queued emails
```

- **Static front end** on GitHub Pages: plain HTML, CSS and JavaScript modules. A strict Content-Security-Policy allows scripts only from the site itself.
- **Backend** in Google Apps Script: one `doPost` router with actions such as `auth.login`, `quiz.submit` and `admin.overview`. Every response is `{ ok, data | error }`.
- **Content-driven catalog**: subjects, units, sections and tests come from `content/<subject>/subject.json`, so adding a subject needs no code changes.
- **Database**: a Google Sheet with six tabs and readable column names.
- **MCQ Book PDFs** live in a private Google Drive folder (**MCA Cyber Practice Portal - Study PDFs**). Only logged-in
  students can download them, through the `study.pdf` action; nothing is in the public repository or website.
- **Announcements** are queued in the Outbox sheet and sent by a time-driven trigger (`processOutbox`, every 10 minutes while emails are waiting).
  Each run keeps 20 of the day's 100 emails for sign-up codes, so a long list simply continues the next day. The trigger removes itself when the Outbox is empty.

## Security design

- **Passwords** are hashed with PBKDF2-HMAC-SHA256 (10,000 iterations, random salt per user); plain passwords are never stored.
- **Sessions** use signed tokens (HMAC-SHA256) that last 7 days. Changing a password, resetting it, or being blocked signs out every device.
- **Email ownership** is proven once at registration with a 6-digit code (only its hash is stored, it expires in 10 minutes, and 5 wrong tries cancel it).
- **No temporary email**: only an allow-list of providers (Gmail, Outlook/Hotmail/Live, Yahoo, iCloud) can register. Gmail dots and `+tags` are normalised, so one inbox gets one account.
- **Brute force**: 5 wrong passwords lock the account for 15 minutes. Code requests are rate-limited per email and globally, which also protects the 100 emails/day Gmail quota.
- **Answer key never reaches the browser during a test.** Scores, timing and attempt numbers are computed on the server, and late submissions are flagged.
  Answers are only visible to logged-in students in the MCQ Book (study material), never in the public site or repository.
- **MCQ Book downloads** need a login, are rate-limited (10 per 10 minutes per student) and recorded in AuditLog (`STUDY_DOWNLOAD`).
- **Sheet/Excel formula injection** is blocked on the server (when writing cells) and in the CSV export.
- **Admin actions** check the `admin` role on the server for every request.

## Project structure

```
├── frontend/                 Website published to GitHub Pages
│   ├── index.html            Login · register · forgot password
│   ├── dashboard.html        Subjects and recent attempts
│   ├── subject.html          Subject → MCQ Book card + sections (Theory / Practical) → tests
│   ├── study.html            MCQ Book: read online, search, hide answers, download PDF
│   ├── quiz.html             Timed test
│   ├── result.html           Score and answer review
│   ├── profile.html          Account, password, progress per subject, history
│   ├── admin.html            Admin panel
│   └── assets/
│       ├── css/              base.css, components.css, pages/
│       ├── img/              logos
│       └── js/
│           ├── config.js     ← API_URL goes here
│           ├── core/         api, session, router, dom, format
│           ├── components/   layout, ui, widgets
│           ├── pages/        one module per page
│           └── utils/        csv export, PDF download
├── backend/
│   ├── appsscript.json       Apps Script manifest (timezone, web app access)
│   └── src/                  Config, Main (router), Auth, Users, Quiz, Study, Admin, Notify, Security, Db, Validate, Mail, Errors, Util, Setup
├── content/                  One folder per subject (private, not committed)
│   ├── csf/                  subject.json · question-bank.json · CSF_MCQ_Bank_300.pdf · CSF_MCQ_Book.pdf
│   ├── eh/                   subject.json · question-bank.json · EH_MCQ_Bank_300.pdf · EH_MCQ_Book.pdf
│   └── df/                   subject.json · question-bank.json · DF_MCQ_Bank_300.pdf · DF_MCQ_Book.pdf
├── tools/
│   ├── build-backend.mjs     Validates content and builds the single paste-ready dist/apps-script/Code.gs
│   ├── build-study-pdfs.py   Builds content/<id>/<CODE>_MCQ_Book.pdf (needs Python 3 + Google Chrome)
│   ├── dev-server.mjs        Runs the whole site locally (backend in a simulator)
│   └── gas-sim/              Apps Script service simulator used by tests and the dev server
├── tests/                    Backend tests (node --test)
├── docs/
│   ├── DEPLOYMENT.md         Step-by-step setup
│   ├── ADDING-A-SUBJECT.md   How to add a subject (practicals, next semester…) and announce it
│   └── subject-template/     Starter subject.json + question-bank.json
└── dist/                     Generated Apps Script file (not committed)
```

## Run it locally

Requires Node.js 20 or later.

```bash
npm run dev     # http://localhost:8787  (demo accounts use the password Password123)
npm test        # build + backend test suite
```

In local mode, emails (verification codes and announcements) are printed in the terminal instead of being sent,
and the background announcement sender runs every few seconds. MCQ Book PDFs are served from `content/<id>/`.

## Deploy

See **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**. In short: create a Google Sheet, paste the single file `dist/apps-script/Code.gs`
into its Apps Script editor, run `setup()`, deploy as a web app, put the URL in `frontend/assets/js/config.js`, and push.

## Adding a subject

See **[docs/ADDING-A-SUBJECT.md](docs/ADDING-A-SUBJECT.md)**: copy the template into `content/<id>/`, add questions,
run `npm run build`, paste the new `Code.gs` and deploy a new version. No code changes are needed. Then announce it from
**Admin → Announcements**.

## Configuration

Backend settings are in `backend/src/Config.gs`: admin emails, allowed email providers (add a college domain there),
limits, session length, the site URL used in emails, how long a subject counts as "New", and announcement sending limits. Subjects and tests are configured in `content/<subject>/subject.json`.

## License

MIT. This is an unofficial practice portal; it is not affiliated with LJ University.
