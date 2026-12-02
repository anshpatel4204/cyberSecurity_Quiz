# Adding a subject

Subjects are pure content. The dashboard, subject pages, statistics, admin reports and Excel export
pick up a new subject automatically. No code changes are needed.

## 1. Create the folder

```
content/
└── eh/                       ← folder name = subject id (short, lowercase)
    ├── subject.json          ← copy from docs/subject-template/subject.json
    └── question-bank.json    ← copy from docs/subject-template/question-bank.json
```

## 2. Describe the subject (`subject.json`)

| Field | Meaning |
|---|---|
| `id` | Same as the folder name, e.g. `eh` |
| `code` | Short label shown on badges, e.g. `EH` |
| `name`, `description` | Shown on the dashboard |
| `order` | Position on the dashboard (CSF is 1) |
| `status` | `live` (tests available) or `coming-soon` (card shown, tests hidden) |
| `units` | Unit number → unit name, e.g. `{ "1": "Ethical Hacking Fundamentals & IT Act" }` |
| `sections` | e.g. `Theory` and later `Practical`, each with its list of tests |

Each test: `{ "id": "eh-u1", "set": "u1", "unit": 1, "title": "Unit 1 · …", "minutes": 60 }`.
Use `"unit": null` for a mock test that mixes units. The test `id` must start with the subject id.

Tip: to announce a subject before its questions are ready, add only `subject.json` with `"status": "coming-soon"`
and `"sections": []`. Students see a "Coming soon" card.

## 3. Add questions (`question-bank.json`)

One array per `set` used by the tests:

```json
{
  "u1": [
    { "id": "eh-u1-q01", "unit": 1, "q": "Question?", "o": { "a": "…", "b": "…", "c": "…", "d": "…" }, "a": "b", "e": "Why B is correct." }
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

## Practical sections

A `Practical` section works today for MCQs about practical work: commands, tool options and reading outputs.
Planned next: question types that show terminal output in a code block, "type the command" questions,
and per-experiment practical guides with viva questions.
