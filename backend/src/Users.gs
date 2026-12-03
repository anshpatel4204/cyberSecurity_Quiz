/**
 * Users.gs: the student's own profile, email preference, statistics and password change.
 */
var Stats = (function () {
  function avg(list) { return list.length ? Util.round1(list.reduce(function (s, x) { return s + x; }, 0) / list.length) : null; }

  // Statistics for one subject's attempt rows (per test and per unit).
  function subject(subjectId, rows) {
    var info = Catalog.subjectInfo(subjectId);
    var byTest = {}, unitCorrect = {}, unitTotal = {};
    rows.forEach(function (a) {
      var t = byTest[a.TestId] || (byTest[a.TestId] = { testId: a.TestId, title: a.TestTitle, pcts: [] });
      t.pcts.push(Util.num(a.Percent));
      Util.parseUnitScores(a.UnitScores).forEach(function (u) {
        unitCorrect[u.unit] = (unitCorrect[u.unit] || 0) + u.correct;
        unitTotal[u.unit] = (unitTotal[u.unit] || 0) + u.total;
      });
    });
    var pcts = rows.map(function (a) { return Util.num(a.Percent); });
    var units = Quiz.unitList(subjectId, Object.keys(unitTotal).map(function (u) {
      return { unit: Number(u), correct: unitCorrect[u], total: unitTotal[u] };
    }).sort(function (x, y) { return x.unit - y.unit; }));
    var weakest = units.slice().sort(function (x, y) { return x.percent - y.percent; })[0] || null;
    return {
      id: info.id, code: info.code, name: info.name, attempts: rows.length,
      avgPercent: avg(pcts), bestPercent: pcts.length ? Math.max.apply(null, pcts) : null,
      tests: Object.keys(byTest).map(function (k) {
        var t = byTest[k];
        return { testId: t.testId, title: t.title, attempts: t.pcts.length, bestPercent: Math.max.apply(null, t.pcts),
          lastPercent: t.pcts[t.pcts.length - 1], avgPercent: avg(t.pcts) };
      }),
      units: units, weakestUnit: weakest
    };
  }

  // Statistics across all subjects, grouped by subject.
  function summarise(rows) {
    var groups = {};
    rows.forEach(function (a) { (groups[a.Subject] = groups[a.Subject] || []).push(a); });
    var order = Catalog.subjects().map(function (s) { return s.id; });
    var subjects = Object.keys(groups).sort(function (x, y) { return order.indexOf(x) - order.indexOf(y); })
      .map(function (id) { return subject(id, groups[id]); });
    var weakest = null;
    subjects.forEach(function (s) {
      if (s.weakestUnit && (!weakest || s.weakestUnit.percent < weakest.percent)) {
        weakest = { subjectId: s.id, subjectCode: s.code, unit: s.weakestUnit.unit, name: s.weakestUnit.name, percent: s.weakestUnit.percent };
      }
    });
    var pcts = rows.map(function (a) { return Util.num(a.Percent); });
    return {
      totalAttempts: rows.length, avgPercent: avg(pcts), bestPercent: pcts.length ? Math.max.apply(null, pcts) : null,
      weakest: weakest, subjects: subjects
    };
  }

  return { summarise: summarise, subject: subject };
})();

var Users = (function () {
  var USERS = CONFIG.SHEETS.USERS;

  function me(req) {
    var u = Auth.requireUser(req);
    var rows = Quiz.userAttempts(u.UserId);
    return { user: Auth.publicUser(u), stats: Stats.summarise(rows), recent: rows.map(Quiz.attemptSummary).reverse().slice(0, 100) };
  }

  function updateProfile(req) {
    var u = Auth.requireUser(req);
    var name = Validate.name(req.name);
    Db.withLock(function () { Db.update(USERS, u._row, { Name: name }); });
    u.Name = name;
    Db.audit(u.Email, 'PROFILE_UPDATED');
    return { user: Auth.publicUser(u) };
  }

  // Announcement emails on/off. Sign-up and password-reset codes are always sent.
  function updatePreferences(req) {
    var u = Auth.requireUser(req);
    if (typeof req.emailUpdates !== 'boolean') throw Errors.badRequest('Choose whether you want email updates.');
    Db.requireColumns(USERS);
    var value = req.emailUpdates ? 'on' : 'off';
    Db.withLock(function () { Db.update(USERS, u._row, { EmailUpdates: value }); });
    u.EmailUpdates = value;
    Db.audit(u.Email, req.emailUpdates ? 'EMAIL_UPDATES_ON' : 'EMAIL_UPDATES_OFF');
    return { user: Auth.publicUser(u) };
  }

  function changePassword(req) {
    var u = Auth.requireUser(req);
    if (!Security.checkPassword(String(req.currentPassword || ''), u.PasswordSalt, u.PasswordHash)) {
      throw Errors.make('WRONG_PASSWORD', 'Your current password is incorrect.');
    }
    var password = Validate.password(req.newPassword);
    var pw = Security.hashPassword(password);
    var sv = (Number(u.SessionVersion) || 0) + 1;
    Db.withLock(function () { Db.update(USERS, u._row, { PasswordHash: pw.hash, PasswordSalt: pw.salt, SessionVersion: sv }); });
    u.SessionVersion = sv;
    Db.audit(u.Email, 'PASSWORD_CHANGED');
    return Auth.issueSession(u); // other devices are signed out; this one gets a fresh session
  }

  return { me: me, updateProfile: updateProfile, updatePreferences: updatePreferences, changePassword: changePassword };
})();
