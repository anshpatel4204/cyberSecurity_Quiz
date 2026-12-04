# Adding a subject

Subjects are pure content. The dashboard, subject pages, statistics, admin reports and Excel export
pick up a new subject automatically. No code changes are needed.

## 1. Create the folder

```
content/
└── ma/                       ← folder name = subject id (short, lowercase)
    ├── subject.json          ← copy from docs/subject-template/subject.json
    └── question-bank.json    ← copy from docs/subject-template/question-bank.json
```

## 2. Describe the subject (`subject.json`)

| Field | Meaning |
|---|---|
| `id` | Same as the folder name, e.g. `ma` |
| `code` | Short label shown on badges, e.g. `MA` |
| `name`, `description` | Shown on the dashboard |
| `order` | Position on the dashboard (CSF is 1, EH is 2, DF is 3) |
| `status` | `live` (tests available) or `coming-soon` (card shown, tests hidden) |
| `studyPdf` | Optional MCQ Book PDF file name, e.g. `"MA_MCQ_Book.pdf"`. Shows the **Download PDF** button (see step 4). Reading the book online works without it |
| `addedOn` | Optional date the subject went live, e.g. `"2026-12-03"`. For 14 days (`CONFIG.NEW_SUBJECT_DAYS`) it shows a **New** badge and a dashboard banner |
| `units` | Unit number → unit name, e.g. `{ "1": "Foundations & Legal Framework" }` |
| `sections` | e.g. `Theory` and later `Practical`, each with its list of tests |

Each test: `{ "id": "ma-u1", "set": "u1", "unit": 1, "title": "Unit 1 · …", "minutes": 60 }`.
`content/eh/subject.json` and `content/df/subject.json` are complete working examples.
Use `"unit": null` for a mock test that mixes units. The test `id` must start with the subject id.

Tip: to announce a subject before its questions are ready, add only `subject.json` with `"status": "coming-soon"`
and `"sections": []`. Students see a "Coming soon" card.

## 3. Add questions (`question-bank.json`)

One array per `set` used by the tests:

```json
{
  "u1": [
    { "id": "ma-u1-q01", "unit": 1, "q": "Question?", "o": { "a": "…", "b": "…", "c": "…", "d": "…" }, "a": "b", "e": "Why B is correct." }
  ]
}
```

Rules checked by the build: unique ids that start with the subject id, units listed in `subject.json`,
four different options, an answer `a`–`d`, and an explanation.

## 4. Build, check and publish

```bash
npm run build      # validates everything and prints a summary per subject
npm run dev        # try it locally at http://localhost:8787
```

Then paste the new `dist/apps-script/Code.gs` into the Apps Script editor and use
**Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy**. The website itself does not need to change.

**MCQ Book PDF** (if you set `studyPdf`):

```bash
python3 tools/build-study-pdfs.py ma   # writes content/ma/MA_MCQ_Book.pdf (needs Python 3 + Google Chrome)
```

Upload that file to the private Drive folder **MCA Cyber Practice Portal - Study PDFs** and run `setup()` once: the log
shows **OK** next to the subject. The PDF follows the same layout as the tests (Unit 1–5, then the Full Mock).
Rebuild and re-upload it whenever the questions change.

## 5. Tell the students

Open **Admin → Announcements**. The new subject is already selected with a ready-made email listing its tests.
Edit it if you like, click **Send a test to me** to check it, then **Send to N students**.

- Emails go out in the background every 10 minutes, so you can close the page. Progress shows in the same tab and in
  the **Announcements** and **Outbox** sheets.
- A free Gmail account can email 100 people a day. 20 are always kept for sign-up and password-reset codes, so with
  more than 80 students the rest continue automatically the next day.
- Each subject can be announced once. Students who switched off **Email me when new subjects are added** on their
  Profile page, or who are blocked, are skipped. **Cancel the rest** stops emails that have not gone out yet.

## Practical sections

A `Practical` section works today for MCQs about practical work: commands, tool options and reading outputs.
Planned next: question types that show terminal output in a code block, "type the command" questions,
and per-experiment practical guides with viva questions.
