/**
 * Admin.gs: read-only reports for the admin panel plus blocking/unblocking students.
 * Every function checks that the caller has the "admin" role.
 */
var Admin = (function () {
  var USERS = CONFIG.SHEETS.USERS, ATTEMPTS = CONFIG.SHEETS.ATTEMPTS, ANSWERS = CONFIG.SHEETS.ANSWERS;
  var DAY = 86400000;

  function studentRow(u, attempts) {
    var mine = attempts.filter(function (a) { return a.UserId === u.UserId; });
    var s = Stats.summarise(mine);
    return {
      id: u.UserId, name: u.Name, email: u.Email, role: u.Role, status: u.Status, emailUpdates: Util.wantsEmails(u),
      createdAt: Util.iso(u.CreatedAt), lastLoginAt: Util.iso(u.LastLoginAt),
      attempts: s.totalAttempts, avgPercent: s.avgPercent, bestPercent: s.bestPercent,
      lastAttemptAt: mine.length ? Util.iso(mine[mine.length - 1].SubmittedAt) : null
    };
  }

  function withPerson(a) {
    var s = Quiz.attemptSummary(a);
    s.userId = a.UserId; s.name = a.Name; s.email = a.Email;
    return s;
  }

  function overview(req) {
    Auth.requireAdmin(req);
    var users = Db.all(USERS), attempts = Db.all(ATTEMPTS), now = Date.now();
    var students = users.filter(function (u) { return u.Role !== 'admin'; });
    var today = new Date(); today.setHours(0, 0, 0, 0);

    var perTest = Catalog.tests().filter(function (x) { return x.subject.status === 'live'; }).map(function (x) {
      var list = attempts.filter(function (a) { return a.TestId === x.test.id; });
      var pcts = list.map(function (a) { return Util.num(a.Percent); });
      var who = {};
      list.forEach(function (a) { who[a.UserId] = true; });
      return {
        testId: x.test.id, title: x.test.title, subjectId: x.subject.id, subjectCode: x.subject.code, section: x.section.name,
        attempts: list.length, students: Object.keys(who).length,
        avgPercent: pcts.length ? Util.round1(pcts.reduce(function (s, p) { return s + p; }, 0) / pcts.length) : null,
        bestPercent: pcts.length ? Math.max.apply(null, pcts) : null
      };
    });

    var subjects = Catalog.subjects().map(function (s) {
      var stats = Stats.subject(s.id, attempts.filter(function (a) { return a.Subject === s.id; }));
      var study = Study.counts(s.id);
      return { id: s.id, code: s.code, name: s.name, status: s.status, attempts: stats.attempts,
        avgPercent: stats.avgPercent, units: stats.units, studyReads: study.reads, studyDownloads: study.downloads };
    });

    var daily = [];
    for (var d = 13; d >= 0; d--) {
      var start = new Date(today.getTime() - d * DAY), end = start.getTime() + DAY;
      daily.push({ date: Util.iso(start), attempts: attempts.filter(function (a) {
        var t = new Date(a.SubmittedAt).getTime(); return t >= start.getTime() && t < end; }).length });
    }
    var pcts = attempts.map(function (a) { return Util.num(a.Percent); });
    return {
      totals: {
        students: students.length,
        activeLast7Days: students.filter(function (u) { return u.LastLoginAt && now - new Date(u.LastLoginAt).getTime() < 7 * DAY; }).length,
        blocked: students.filter(function (u) { return u.Status !== 'active'; }).length,
        attempts: attempts.length,
        attemptsToday: attempts.filter(function (a) { return new Date(a.SubmittedAt).getTime() >= today.getTime(); }).length,
        avgPercent: pcts.length ? Util.round1(pcts.reduce(function (s, p) { return s + p; }, 0) / pcts.length) : null
      },
      subjects: subjects, perTest: perTest, daily: daily,
      recent: attempts.slice(-10).reverse().map(withPerson),
      sheetUrl: Db.spreadsheet().getUrl()
    };
  }

  function students(req) {
    Auth.requireAdmin(req);
    var attempts = Db.all(ATTEMPTS);
    return { students: Db.all(USERS).map(function (u) { return studentRow(u, attempts); }).reverse() };
  }

  function student(req) {
    Auth.requireAdmin(req);
    var u = Auth.findById(String(req.userId || ''));
    if (!u) throw Errors.notFound('Student not found.');
    var rows = Quiz.userAttempts(u.UserId);
    return { student: studentRow(u, rows), stats: Stats.summarise(rows), attempts: rows.map(Quiz.attemptSummary).reverse() };
  }

  function attempts(req) {
    Auth.requireAdmin(req);
    return { attempts: Db.all(ATTEMPTS).map(withPerson).reverse() };
  }

  // Per-question difficulty for one test: how many answered, % correct, which options were picked.
  function questions(req) {
    Auth.requireAdmin(req);
    var found = Catalog.findTest(String(req.testId || ''));
    if (!found) throw Errors.notFound('This test does not exist.');
    var stats = {};
    Db.all(ANSWERS).forEach(function (r) {
      if (r.TestId !== found.test.id) return;
      var s = stats[r.QuestionId] || (stats[r.QuestionId] = { answered: 0, correct: 0, skipped: 0, picks: { a: 0, b: 0, c: 0, d: 0 } });
      if (r.Chosen === '-' || !r.Chosen) { s.skipped++; return; }
      s.answered++;
      if (r.IsCorrect === true || r.IsCorrect === 'TRUE' || r.IsCorrect === 'true') s.correct++;
      if (s.picks[r.Chosen] !== undefined) s.picks[r.Chosen]++;
    });
    var list = Catalog.questions(found.test).map(function (q, i) {
      var s = stats[q.id] || { answered: 0, correct: 0, skipped: 0, picks: { a: 0, b: 0, c: 0, d: 0 } };
      var seen = s.answered + s.skipped;
      return { no: i + 1, id: q.id, unit: q.unit, q: q.q, o: q.o, a: q.a, seen: seen, answered: s.answered,
        skipped: s.skipped, correctPercent: seen ? Util.pct(s.correct, seen) : null, picks: s.picks };
    });
    return { test: { id: found.test.id, title: found.test.title, subjectCode: found.subject.code }, questions: list };
  }

  function setStatus(req) {
    var admin = Auth.requireAdmin(req);
    var status = req.status === 'blocked' ? 'blocked' : 'active';
    var u = Auth.findById(String(req.userId || ''));
    if (!u) throw Errors.notFound('Student not found.');
    if (u.UserId === admin.UserId) throw Errors.badRequest('You cannot block your own account.');
    var fields = { Status: status };
    if (status === 'blocked') fields.SessionVersion = (Number(u.SessionVersion) || 0) + 1; // sign them out
    Db.withLock(function () { Db.update(USERS, u._row, fields); });
    Db.audit(admin.Email, status === 'blocked' ? 'USER_BLOCKED' : 'USER_UNBLOCKED', u.Email);
    u.Status = status;
    return { student: studentRow(u, Quiz.userAttempts(u.UserId)) };
  }

  return { overview: overview, students: students, student: student, attempts: attempts,
    questions: questions, setStatus: setStatus };
})();
