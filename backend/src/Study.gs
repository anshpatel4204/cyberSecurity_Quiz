/**
 * Study.gs: study material for each subject, for logged-in students only.
 *
 *  - study.book: every test of a subject with its questions, answers and explanations (the "Read online" page).
 *  - study.pdf:  the subject's MCQ Book PDF. The PDFs live in a private Google Drive folder named
 *    CONFIG.STUDY.FOLDER_NAME (create it once and upload the files from content/<subject>/), so they are
 *    never public on the website or in the GitHub repository. Every download is counted and audited.
 */
var Study = (function () {
  var S = CONFIG.STUDY;
  var FOLDER_KEY = 'STUDY_FOLDER_ID';

  function liveSubject(id) {
    var s = Catalog.subject(String(id || ''));
    if (!s || s.status !== 'live') throw Errors.notFound('This subject does not exist.');
    return s;
  }

  /* ---------- usage counters (Script Properties; approximate, for the admin overview) ---------- */
  function counterKey(subjectId, kind) { return 'study.' + subjectId + '.' + kind; }

  function bump(subjectId, kind) {
    try {
      var props = PropertiesService.getScriptProperties(), key = counterKey(subjectId, kind);
      props.setProperty(key, String(Number(props.getProperty(key) || 0) + 1));
    } catch (e) { console.error('study counter: ' + e); }
  }

  function counts(subjectId) {
    var props = PropertiesService.getScriptProperties();
    return {
      reads: Number(props.getProperty(counterKey(subjectId, 'reads')) || 0),
      downloads: Number(props.getProperty(counterKey(subjectId, 'downloads')) || 0)
    };
  }

  /* ---------- Google Drive ---------- */
  // The folder is found by name once, then remembered by id (renaming it later is fine).
  function folder() {
    var props = PropertiesService.getScriptProperties();
    var id = props.getProperty(FOLDER_KEY);
    if (id) {
      try {
        var known = DriveApp.getFolderById(id);
        if (!known.isTrashed()) return known;
      } catch (e) { /* deleted, or no longer accessible: look it up again by name */ }
    }
    var it = DriveApp.getFoldersByName(S.FOLDER_NAME);
    while (it.hasNext()) {
      var f = it.next();
      if (!f.isTrashed()) { props.setProperty(FOLDER_KEY, f.getId()); return f; }
    }
    return null;
  }

  function fileIn(f, name) {
    if (!f) return null;
    var it = f.getFilesByName(name);
    while (it.hasNext()) {
      var file = it.next();
      if (!file.isTrashed()) return file;
    }
    return null;
  }

  /* ---------- actions ---------- */
  function book(req) {
    Auth.requireUser(req);
    var s = liveSubject(req.subjectId);
    var tests = [];
    s.sections.forEach(function (sec) {
      sec.tests.forEach(function (t) {
        tests.push({
          id: t.id, title: t.title, unit: t.unit, minutes: t.minutes, section: sec.id,
          questions: Catalog.questions(t).map(function (q) { return { id: q.id, unit: q.unit, q: q.q, o: q.o, a: q.a, e: q.e }; })
        });
      });
    });
    bump(s.id, 'reads');
    return {
      subject: { id: s.id, code: s.code, name: s.name, units: s.units, pdf: s.studyPdf || null },
      tests: tests
    };
  }

  function pdf(req) {
    var user = Auth.requireUser(req);
    var s = liveSubject(req.subjectId);
    if (!s.studyPdf) throw Errors.notFound('There is no PDF for this subject yet.');
    if (!RateLimit.allow('study-pdf:' + user.UserId, S.DOWNLOADS_PER_10_MIN, 600)) {
      throw Errors.rateLimited('Too many downloads. Please wait a few minutes and try again.');
    }
    var file = fileIn(folder(), s.studyPdf);
    if (!file) throw Errors.make('STUDY_NOT_READY', 'The ' + s.code + ' PDF is not available yet. Please try again later.');
    var bytes = file.getBlob().getBytes();
    if (bytes.length > S.MAX_PDF_BYTES) throw Errors.server('This PDF is too large to download through the portal.');
    bump(s.id, 'downloads');
    Db.audit(user.Email, 'STUDY_DOWNLOAD', s.code + ' · ' + s.studyPdf);
    return { name: s.studyPdf, mime: 'application/pdf', size: bytes.length, data: Utilities.base64Encode(bytes) };
  }

  /** Used by setup(): reports the Drive folder and which PDFs are present. */
  function check() {
    var f = folder(), lines = [];
    if (!f) {
      lines.push('Study PDFs: create a Google Drive folder named "' + S.FOLDER_NAME + '" and upload the MCQ Book PDFs into it.');
    } else {
      lines.push('Study PDFs folder: ' + f.getUrl());
    }
    Catalog.subjects().forEach(function (s) {
      if (s.status !== 'live' || !s.studyPdf) return;
      lines.push('  ' + (fileIn(f, s.studyPdf) ? 'OK       ' : 'MISSING  ') + s.code + ': ' + s.studyPdf);
    });
    return lines;
  }

  return { book: book, pdf: pdf, counts: counts, check: check };
})();
