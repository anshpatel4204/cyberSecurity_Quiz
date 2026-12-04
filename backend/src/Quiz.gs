/**
 * Quiz.gs: the subject catalog, starting and submitting tests, history and answer review.
 * Correct answers never leave the server until a test has been submitted.
 */
var Catalog = (function () {
  // Subjects, sections and tests are generated into QUESTION_BANK from content/<subject>/subject.json.
  function subjects() { return QUESTION_BANK.subjects; }

  function subject(id) {
    var list = subjects();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function tests() {
    var out = [];
    subjects().forEach(function (s) {
      s.sections.forEach(function (sec) {
        sec.tests.forEach(function (t) { out.push({ subject: s, section: sec, test: t }); });
      });
    });
    return out;
  }

  function findTest(testId) {
    var all = tests();
    for (var i = 0; i < all.length; i++) if (all[i].test.id === testId) return all[i];
    return null;
  }

  function questions(test) {
    var set = QUESTION_BANK.sets[test.set];
    if (!set) throw Errors.server('Question set "' + test.set + '" is missing from QuestionBank.');
    return set;
  }

  function unitTotals(test) {
    var totals = {};
    questions(test).forEach(function (q) { totals[q.unit] = (totals[q.unit] || 0) + 1; });
    return totals;
  }

  function unitName(subjectId, unit) {
    var s = subject(subjectId);
    return (s && s.units && s.units[unit]) || '';
  }

  // A live subject is "new" for CONFIG.NEW_SUBJECT_DAYS days after the addedOn date in its subject.json.
  function isNew(s) {
    if (!s || !s.addedOn || s.status !== 'live') return false;
    var age = Date.now() - new Date(s.addedOn + 'T00:00:00').getTime();
    return age >= 0 && age < CONFIG.NEW_SUBJECT_DAYS * 86400000;
  }

  function subjectInfo(subjectId) {
    var s = subject(subjectId);
    return { id: subjectId, code: s ? s.code : String(subjectId).toUpperCase(), name: s ? s.name : subjectId };
  }

  return { subjects: subjects, subject: subject, tests: tests, findTest: findTest, questions: questions,
    unitTotals: unitTotals, unitName: unitName, subjectInfo: subjectInfo, isNew: isNew };
})();

var Quiz = (function () {
  var ATTEMPTS = CONFIG.SHEETS.ATTEMPTS, ANSWERS = CONFIG.SHEETS.ANSWERS;

  function unitList(subjectId, scores) {
    return scores.map(function (u) {
      return { unit: u.unit, name: Catalog.unitName(subjectId, u.unit), correct: u.correct, total: u.total,
        percent: Util.pct(u.correct, u.total) };
    });
  }

  function attemptSummary(a) {
    var subj = Catalog.subjectInfo(a.Subject);
    return {
      id: a.AttemptId, subjectId: subj.id, subjectCode: subj.code, subjectName: subj.name, section: a.Section,
      testId: a.TestId, testTitle: a.TestTitle, attemptNo: Util.num(a.AttemptNo),
      score: Util.num(a.Score), total: Util.num(a.Total), percent: Util.num(a.Percent),
      units: unitList(a.Subject, Util.parseUnitScores(a.UnitScores)),
      timeTakenSec: Util.num(a.TimeTakenSec), startedAt: Util.iso(a.StartedAt), submittedAt: Util.iso(a.SubmittedAt),
      status: a.Status
    };
  }

  function userAttempts(userId) {
    return Db.all(ATTEMPTS).filter(function (a) { return a.UserId === userId; });
  }

  function catalog(req) {
    var user = Auth.requireUser(req);
    var mine = userAttempts(user.UserId);
    return {
      subjects: Catalog.subjects().map(function (s) {
        return {
          id: s.id, code: s.code, name: s.name, description: s.description, status: s.status, units: s.units,
          addedOn: s.addedOn || null, isNew: Catalog.isNew(s), hasStudyPdf: !!s.studyPdf,
          sections: s.sections.map(function (sec) {
            return {
              id: sec.id, name: sec.name, description: sec.description || '',
              tests: sec.tests.map(function (t) {
                var list = mine.filter(function (a) { return a.TestId === t.id; });
                var best = list.reduce(function (m, a) { return Math.max(m, Util.num(a.Percent)); }, 0);
                var last = list.length ? list[list.length - 1] : null;
                return {
                  id: t.id, title: t.title, unit: t.unit, minutes: t.minutes, questions: t.questions,
                  attempts: list.length, bestPercent: list.length ? best : null,
                  lastPercent: last ? Util.num(last.Percent) : null, lastAt: last ? Util.iso(last.SubmittedAt) : null
                };
              })
            };
          })
        };
      })
    };
  }

  function start(req) {
    var user = Auth.requireUser(req);
    var found = Catalog.findTest(String(req.testId || ''));
    if (!found || found.subject.status !== 'live') throw Errors.notFound('This test does not exist.');
    var t = found.test, now = Date.now();
    var attemptId = 'a_' + now.toString(36) + Security.randomHex(3);
    var token = Security.sign({ t: 'a', aid: attemptId, uid: user.UserId, tid: t.id, st: now,
      exp: now + 6 * 3600 * 1000 });
    return {
      attempt: { id: attemptId, token: token, testId: t.id, title: t.title,
        subjectId: found.subject.id, subjectCode: found.subject.code, subjectName: found.subject.name, section: found.section.id,
        minutes: t.minutes, startedAt: new Date(now).toISOString(), endsAt: new Date(now + t.minutes * 60000).toISOString() },
      questions: Catalog.questions(t).map(function (q) { return { id: q.id, unit: q.unit, q: q.q, o: q.o }; })
    };
  }

  function buildReview(test, chosenById) {
    return Catalog.questions(test).map(function (q) {
      return { id: q.id, unit: q.unit, q: q.q, o: q.o, a: q.a, e: q.e, chosen: chosenById[q.id] || null };
    });
  }

  function submit(req) {
    var user = Auth.requireUser(req);
    var p = Security.verify(req.attemptToken);
    if (!p || p.t !== 'a' || p.uid !== user.UserId) {
      throw Errors.make('ATTEMPT_INVALID', 'This test session is no longer valid. Please start the test again.');
    }
    var found = Catalog.findTest(p.tid);
    if (!found) throw Errors.notFound('This test does not exist.');
    var t = found.test, subjectId = found.subject.id;
    var given = req.answers && typeof req.answers === 'object' ? req.answers : {};

    var existing = Db.find(ATTEMPTS, function (a) { return a.AttemptId === p.aid; });
    if (existing) return resultFor(existing, t);

    var questions = Catalog.questions(t), score = 0, correctByUnit = {}, chosen = {};
    var totals = Catalog.unitTotals(t);
    var now = new Date();
    var answerRows = questions.map(function (q) {
      var c = String(given[q.id] || '').toLowerCase();
      if (['a', 'b', 'c', 'd'].indexOf(c) === -1) c = '';
      chosen[q.id] = c || null;
      var ok = c === q.a;
      if (ok) { score++; correctByUnit[q.unit] = (correctByUnit[q.unit] || 0) + 1; }
      return { AttemptId: p.aid, UserId: user.UserId, Subject: subjectId, TestId: t.id, QuestionId: q.id, Unit: q.unit,
        Chosen: c || '-', Correct: q.a, IsCorrect: ok, SubmittedAt: now };
    });
    var unitScores = Object.keys(totals).sort(function (a, b) { return a - b; }).map(function (u) {
      return { unit: Number(u), correct: correctByUnit[u] || 0, total: totals[u] };
    });
    var elapsedSec = Math.max(0, Math.round((now.getTime() - p.st) / 1000));
    var limitSec = t.minutes * 60;
    var status = elapsedSec > limitSec + CONFIG.QUIZ.LATE_GRACE_SECONDS ? 'late' : 'completed';

    var row = Db.withLock(function () {
      var again = Db.find(ATTEMPTS, function (a) { return a.AttemptId === p.aid; });
      if (again) return again;
      var previous = userAttempts(user.UserId).filter(function (a) { return a.TestId === t.id; }).length;
      var r = {
        AttemptId: p.aid, UserId: user.UserId, Name: user.Name, Email: user.Email,
        Subject: subjectId, Section: found.section.id, TestId: t.id, TestTitle: t.title, AttemptNo: previous + 1,
        Score: score, Total: questions.length, Percent: Util.pct(score, questions.length),
        UnitScores: Util.formatUnitScores(unitScores), TimeTakenSec: Math.min(elapsedSec, limitSec),
        StartedAt: new Date(p.st), SubmittedAt: now, Status: status
      };
      Db.insert(ATTEMPTS, r);
      Db.insertMany(ANSWERS, answerRows);
      return r;
    });
    return { attempt: attemptSummary(row), review: buildReview(t, chosen) };
  }

  function resultFor(attemptRow, test) {
    var chosen = {};
    Db.all(ANSWERS).forEach(function (r) {
      if (r.AttemptId === attemptRow.AttemptId) chosen[r.QuestionId] = r.Chosen === '-' ? null : r.Chosen;
    });
    return { attempt: attemptSummary(attemptRow), review: buildReview(test, chosen) };
  }

  function history(req) {
    var user = Auth.requireUser(req);
    return { attempts: userAttempts(user.UserId).map(attemptSummary).reverse() };
  }

  function review(req) {
    var user = Auth.requireUser(req);
    var a = Db.find(ATTEMPTS, function (x) { return x.AttemptId === String(req.attemptId || ''); });
    if (!a || (a.UserId !== user.UserId && user.Role !== 'admin')) throw Errors.notFound('Attempt not found.');
    var found = Catalog.findTest(a.TestId);
    if (!found) throw Errors.notFound('This test no longer exists.');
    return resultFor(a, found.test);
  }

  return { catalog: catalog, start: start, submit: submit, history: history, review: review,
    attemptSummary: attemptSummary, userAttempts: userAttempts, unitList: unitList };
})();
