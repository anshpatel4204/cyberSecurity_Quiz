# Deployment guide

It takes about 20 minutes. You need the Google account that will own the data (it also sends the verification emails)
and access to the GitHub repository.

## 1. Create the Google Sheet and backend

1. Go to https://sheets.new and name the sheet **MCA Cyber Practice Portal – Data**.
2. Open **Extensions → Apps Script** from that sheet (this attaches the script to the sheet). Name the project **MCA Cyber Practice Portal API**.
3. In the editor:
   - Replace everything in `Code.gs` with the contents of **`dist/apps-script/Code.gs`**. It is one file that contains
     the whole backend and all the questions, so no other script file is needed.
   - (Optional) Click **Project Settings (⚙)**, tick **Show "appsscript.json" manifest file in editor**, open it, and replace it with **`dist/apps-script/appsscript.json`**.
4. Save (Ctrl+S). Choose the function **`setup`** in the toolbar and click **Run**.
   Approve the permission prompts (Google shows "unverified app" because it is your own script: click *Advanced → Go to … (unsafe)*).
   The sheet now has six tabs: **Users, Attempts, Answers, AuditLog, Announcements, Outbox**.
5. Upload the MCQ Book PDFs (see [MCQ Book PDFs](#mcq-book-pdfs) below). The tests work without them; only the
   **Download PDF** button needs them.

## 2. Deploy the backend as a web app

1. Click **Deploy → New deployment → Select type: Web app**.
2. Description: `v2`. **Execute as: Me**. **Who has access: Anyone**.
3. Click **Deploy** and copy the **Web app URL** (it ends with `/exec`).

To check it, open that URL in the browser: it should show `{"ok":true,"data":{"service":"MCA Cyber Practice Portal",...}}`.

## 3. Connect the website

1. Open `frontend/assets/js/config.js` and paste the URL:
   ```js
   API_URL: 'https://script.google.com/macros/s/XXXX/exec',
   ```
2. Commit and push:
   ```bash
   git add -A
   git commit -m "MCA Cyber Practice Portal v2"
   git push
   ```
3. One time only: on GitHub open **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
   The workflow **Deploy site to GitHub Pages** publishes the `frontend/` folder. The site URL does not change.

## 4. Create your admin account

Open the site and register with **anshpatel4204@gmail.com** (the address in `CONFIG.ADMIN_EMAILS`). That account gets the
**Admin** tab automatically. To make someone else an admin later, change their **Role** cell in the **Users** sheet to `admin`.

## MCQ Book PDFs

Each subject's MCQ Book can be read online from the site (that needs nothing extra). The **Download PDF** button sends a
PDF from a **private Google Drive folder** in the same Google account as the script:

1. Build the PDFs: `python3 tools/build-study-pdfs.py` (needs Python 3 and Google Chrome; set `CHROME=` to its path if it
   is not found). It writes `content/csf/CSF_MCQ_Book.pdf`, `content/eh/EH_MCQ_Book.pdf` and `content/df/DF_MCQ_Book.pdf`.
2. In Google Drive, create a folder named exactly **MCA Cyber Practice Portal - Study PDFs** and upload those three files
   (keep the file names). Do **not** share the folder: the script reads it as you, and students can only get the files
   through the site after logging in.
3. Run **`setup()`** in the Apps Script editor. Approve the Google Drive permission (read-only). The execution log shows the
   folder link and **OK** or **MISSING** for every subject's PDF.

To update a PDF later, upload the new file to the same folder and delete (or rename) the old one. No new deployment is needed.
If a PDF is missing, students see "The CSF PDF is not available yet" (with that subject's code) and can still read the book online.

## Updating later

- **Backend code changed:** run `npm run build`, paste the new `dist/apps-script/Code.gs`, run **`setup()`** once (it adds any
  new sheets or columns without touching existing data, and asks for any new permission), then
  **Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy**. Editing the existing deployment keeps the same `/exec` URL.
- **New subject:** see [ADDING-A-SUBJECT.md](ADDING-A-SUBJECT.md).
- **Questions changed:** run `npm run build`, paste the new `dist/apps-script/Code.gs`, and deploy a new version the same way.
- **Website changed:** push to `main`; GitHub Actions publishes it automatically.

## Limits to know

- A free Gmail account can send **100 emails per day** from Apps Script (the count resets 24 hours after the first email).
  Registration, password resets and announcements share it. Announcements always leave 20 for codes and continue the
  next day if needed. The backend also caps codes at 60 per hour.
- Announcements are sent by a **time-driven trigger** (`processOutbox`, every 10 minutes) that the portal installs when you
  send one and removes when everything is sent. You can see it under **Triggers (⏰)** in the Apps Script editor.
- Apps Script answers in about 1–2 seconds per request, which is fine for a quiz site.

## Upgrading to v2.1 (Ethical Hacking, Digital Forensics, MCQ Books + announcements)

Do this once after pulling the version that added EH, DF and the MCQ Books:

1. `npm run build` (needs `content/csf/`, `content/eh/` and `content/df/` on your computer) and copy **`dist/apps-script/Code.gs`**.
2. In the Apps Script editor, replace everything in `Code.gs` with it and save.
3. Create the Drive folder **MCA Cyber Practice Portal - Study PDFs** and upload `content/csf/CSF_MCQ_Book.pdf`,
   `content/eh/EH_MCQ_Book.pdf` and `content/df/DF_MCQ_Book.pdf` (see [MCQ Book PDFs](#mcq-book-pdfs)).
4. Run **`setup()`**. It adds the **EmailUpdates** column to Users and the **Announcements** and **Outbox** sheets,
   keeping all existing rows. Approve the new permissions ("Allow this application to run when you are not present" and
   "See and download all your Google Drive files"). Check the log: all three MCQ Books should say **OK**.
5. **Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy** (same URL).
6. Push the website (`frontend/`) so GitHub Actions publishes the new pages.
7. Open **Admin → Announcements**, send yourself a test, then announce EH. Only one announcement sends at a time:
   announce DF after EH shows **Done**, or send one **General message** that covers both.
