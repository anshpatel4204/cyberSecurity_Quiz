/**
 * Notify.gs: announcement emails to students (admin panel → Announcements).
 *
 * Sending happens in the background. announce() writes one Outbox row per student and installs a
 * time-driven trigger that runs processOutbox() every few minutes. Each run sends as many emails as
 * today's Gmail limit allows while keeping some for sign-up and password-reset codes, so a long list
 * simply continues later. Every student gets an announcement once (one Outbox row each), students who
 * turned email updates off are skipped, and the trigger removes itself when nothing is left to send.
 */
var Notify = (function () {
  var USERS = CONFIG.SHEETS.USERS, ANN = CONFIG.SHEETS.ANNOUNCEMENTS, OUT = CONFIG.SHEETS.OUTBOX;
  var A = CONFIG.ANNOUNCE;
  var HANDLER = 'processOutbox';
  var OPT_OUT_TEXT = 'Don\'t want these emails? Turn off "Email me when new subjects are added" on your Profile page.';

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function site(page) { return CONFIG.SITE_URL.replace(/\/?$/, '/') + page; }

  function requireSheets() { [USERS, ANN, OUT].forEach(function (d) { Db.requireColumns(d); }); }

  function recipients() {
    return Db.all(USERS).filter(function (u) { return u.Status === 'active' && Util.wantsEmails(u); });
  }

  function quota() {
    var remaining = MailApp.getRemainingDailyQuota();
    return { remaining: remaining, reserve: A.RESERVE_FOR_CODES, available: Math.max(0, remaining - A.RESERVE_FOR_CODES) };
  }

  /* ---------- input rules ---------- */
  function cleanTitle(v) {
    var s = Validate.str(v, A.TITLE_MAX).replace(/\s+/g, ' ');
    if (s.length < 3 || s.length > A.TITLE_MAX) throw Errors.badRequest('The subject line must be 3 to ' + A.TITLE_MAX + ' characters.');
    return s;
  }

  function cleanMessage(v) {
    var s = String(v === undefined || v === null ? '' : v).replace(/\r\n?/g, '\n').trim();
    if (s.length < 10 || s.length > A.MESSAGE_MAX) throw Errors.badRequest('The message must be 10 to ' + A.MESSAGE_MAX + ' characters.');
    return s;
  }

  // "subject:<id>" announces a live subject (each subject can be announced once); "" is a general message.
  function cleanTopic(v) {
    var t = String(v || '');
    if (!t) return '';
    var m = /^subject:([a-z0-9]+)$/.exec(t);
    var s = m && Catalog.subject(m[1]);
    if (!s || s.status !== 'live') throw Errors.badRequest('Choose a live subject or a general message.');
    return t;
  }

  /* ---------- email ---------- */
  /** A ready-made announcement for a subject. The admin can edit it before sending. */
  function draftFor(s) {
    var tests = [];
    s.sections.forEach(function (sec) { sec.tests.forEach(function (t) { tests.push(t); }); });
    var total = tests.reduce(function (n, t) { return n + (t.questions || 0); }, 0);
    return {
      topic: 'subject:' + s.id, subjectId: s.id, subjectCode: s.code, subjectName: s.name,
      title: 'New subject on ' + CONFIG.APP_NAME + ': ' + s.name,
      message: s.name + ' (' + s.code + ') is now live on ' + CONFIG.APP_NAME + '.\n\n' +
        'What you can practise:\n' + tests.map(function (t) { return '• ' + t.title + ' (' + t.questions + ' MCQs)'; }).join('\n') + '\n\n' +
        total + ' MCQs in total. Read them first in the ' + s.code + ' MCQ Book (every question with its answer and explanation, ' +
        'online' + (s.studyPdf ? ' or as a PDF' : '') + '), then take the tests. The options are shuffled in every test, ' +
        'so learn the answer, not its letter.\n\n' +
        'Log in and start with Unit 1. All the best for your exams!'
    };
  }

  function compose(name, title, message) {
    var first = String(name || '').trim().split(/\s+/)[0] || 'there';
    var link = site('dashboard.html'), profile = site('profile.html');
    var paras = message.split(/\n{2,}/).map(function (p) {
      return '<p style="margin:0 0 14px">' + esc(p).replace(/\n/g, '<br>') + '</p>';
    }).join('');
    var html =
      '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;margin:auto;padding:24px;color:#12172b;line-height:1.5">' +
      '<h2 style="margin:0 0 4px;color:#2c56e8">' + esc(CONFIG.APP_NAME) + '</h2>' +
      '<p style="margin:0 0 18px;color:#5a6479">' + esc(title) + '</p>' +
      '<p style="margin:0 0 14px">Hi ' + esc(first) + ',</p>' + paras +
      '<p style="margin:22px 0"><a href="' + esc(link) + '" style="background:#2c56e8;color:#ffffff;text-decoration:none;' +
      'padding:11px 20px;border-radius:8px;font-weight:600;display:inline-block">Open the portal</a></p>' +
      '<hr style="border:0;border-top:1px solid #e3e7f0;margin:22px 0 12px">' +
      '<p style="font-size:12px;color:#5a6479;margin:0">You are getting this email because you have an account on ' +
      esc(CONFIG.APP_NAME) + '. Don\'t want these emails? Turn off "Email me when new subjects are added" on your ' +
      '<a href="' + esc(profile) + '" style="color:#5a6479">Profile page</a>.</p>' +
      '</div>';
    var text = 'Hi ' + first + ',\n\n' + message + '\n\nOpen the portal: ' + link + '\n\n--\n' +
      'You are getting this email because you have an account on ' + CONFIG.APP_NAME + '. ' + OPT_OUT_TEXT + ' ' + profile;
    return { subject: title, htmlBody: html, body: text };
  }

  function send(to, name, title, message) {
    var m = compose(name, title, message);
    MailApp.sendEmail({ to: to, subject: m.subject, name: CONFIG.APP_NAME, htmlBody: m.htmlBody, body: m.body });
  }

  /* ---------- background trigger ---------- */
  function ensureTrigger() {
    try {
      var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === HANDLER; });
      if (!has) ScriptApp.newTrigger(HANDLER).timeBased().everyMinutes(A.RUN_EVERY_MINUTES).create();
    } catch (e) {
      console.error('Could not install the announcement trigger: ' + e);
      throw Errors.make('SETUP_NEEDED', 'Background sending is not allowed yet. Open the Apps Script editor, run setup() once and approve the permissions.');
    }
  }

  function removeTrigger() {
    try {
      ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === HANDLER) ScriptApp.deleteTrigger(t); });
    } catch (e) { console.error('Could not remove the announcement trigger: ' + e); }
  }

  // Recounts Sent / Failed / Skipped from the Outbox and closes announcements with nothing left.
  // Returns how many emails are still waiting.
  function refreshCounts() {
    var counts = {};
    Db.all(OUT).forEach(function (o) {
      var c = counts[o.AnnouncementId] || (counts[o.AnnouncementId] = { sent: 0, failed: 0, skipped: 0, queued: 0 });
      if (c[o.Status] !== undefined) c[o.Status]++;
    });
    var left = 0;
    Db.all(ANN).forEach(function (a) {
      if (a.Status !== 'sending') return;
      var c = counts[a.AnnouncementId] || { sent: 0, failed: 0, skipped: 0, queued: 0 };
      var fields = { Sent: c.sent, Failed: c.failed, Skipped: c.skipped };
      if (!c.queued) { fields.Status = 'done'; fields.FinishedAt = new Date(); }
      left += c.queued;
      Db.update(ANN, a._row, fields);
    });
    return left;
  }

  /**
   * One background run. Holds the user lock, not the script lock that web requests use,
   * so students can keep taking tests while emails go out; two runs never overlap.
   */
  function run() {
    var lock = LockService.getUserLock();
    if (!lock.tryLock(1000)) return { busy: true };
    try {
      var active = {};
      Db.all(ANN).forEach(function (a) { if (a.Status === 'sending') active[a.AnnouncementId] = a; });
      if (!Object.keys(active).length) { removeTrigger(); return { sent: 0, waiting: 0 }; }
      var queue = Db.all(OUT).filter(function (o) { return o.Status === 'queued' && active[o.AnnouncementId]; });
      var users = {};
      Db.all(USERS).forEach(function (u) { users[u.UserId] = u; });
      var allowed = Math.min(quota().available, A.MAX_PER_RUN);
      var started = Date.now(), sent = 0;
      for (var i = 0; i < queue.length; i++) {
        if (sent >= allowed || Date.now() - started > 4 * 60 * 1000) break;
        var o = queue[i], a = active[o.AnnouncementId];
        var current = Db.get(OUT, o._row);
        if (!current || current.Status !== 'queued') continue; // cancelled in the meantime
        var u = users[o.UserId];
        if (!u || u.Status !== 'active' || !Util.wantsEmails(u)) { Db.update(OUT, o._row, { Status: 'skipped' }); continue; }
        try {
          send(u.Email, u.Name, String(a.Title), String(a.Message));
          Db.update(OUT, o._row, { Status: 'sent', SentAt: new Date() });
          sent++;
        } catch (e) {
          var msg = String((e && e.message) || e);
          if (/too many times|quota|limit/i.test(msg)) break; // today's limit is used up: the next run continues
          Db.update(OUT, o._row, { Status: 'failed', Error: msg.slice(0, 200) });
        }
      }
      var left = Db.withLock(refreshCounts);
      if (!left) removeTrigger();
      return { sent: sent, waiting: left };
    } finally {
      lock.releaseLock();
    }
  }

  /* ---------- admin actions ---------- */
  function summary(a, waiting) {
    return {
      id: a.AnnouncementId, createdAt: Util.iso(a.CreatedAt), createdBy: a.CreatedBy, topic: a.Topic, title: a.Title,
      status: a.Status, recipients: Util.num(a.Recipients), sent: Util.num(a.Sent), failed: Util.num(a.Failed),
      skipped: Util.num(a.Skipped), waiting: waiting || 0, finishedAt: Util.iso(a.FinishedAt)
    };
  }

  function status(req) {
    Auth.requireAdmin(req);
    requireSheets();
    var users = Db.all(USERS), anns = Db.all(ANN);
    var active = users.filter(function (u) { return u.Status === 'active'; });
    var on = active.filter(Util.wantsEmails);
    var waiting = {}, announced = {};
    Db.all(OUT).forEach(function (o) { if (o.Status === 'queued') waiting[o.AnnouncementId] = (waiting[o.AnnouncementId] || 0) + 1; });
    anns.forEach(function (a) { if (a.Topic && a.Status !== 'cancelled') announced[a.Topic] = true; });
    return {
      audience: { recipients: on.length, optedOut: active.length - on.length, blocked: users.length - active.length },
      quota: quota(),
      runEveryMinutes: A.RUN_EVERY_MINUTES,
      limits: { titleMax: A.TITLE_MAX, messageMax: A.MESSAGE_MAX },
      sending: anns.some(function (a) { return a.Status === 'sending'; }),
      drafts: Catalog.subjects().filter(function (s) { return s.status === 'live'; }).map(function (s) {
        var d = draftFor(s);
        d.isNew = Catalog.isNew(s);
        d.announced = !!announced[d.topic];
        return d;
      }),
      announcements: anns.slice().reverse().map(function (a) { return summary(a, waiting[a.AnnouncementId]); })
    };
  }

  function sendTest(req) {
    var admin = Auth.requireAdmin(req);
    var title = cleanTitle(req.title), message = cleanMessage(req.message);
    if (!RateLimit.allow('announce-test:' + admin.UserId, 5, 600)) throw Errors.rateLimited('You can send 5 test emails every 10 minutes.');
    if (MailApp.getRemainingDailyQuota() < 1) {
      throw Errors.make('MAIL_QUOTA', 'The daily email limit has been reached. Please try again tomorrow.');
    }
    send(admin.Email, admin.Name, title, message);
    Db.audit(admin.Email, 'ANNOUNCEMENT_TEST', title);
    return { to: admin.Email, quota: quota() };
  }

  function announce(req) {
    var admin = Auth.requireAdmin(req);
    var title = cleanTitle(req.title), message = cleanMessage(req.message), topic = cleanTopic(req.topic);
    requireSheets();
    var created = Db.withLock(function () {
      var anns = Db.all(ANN);
      if (anns.some(function (a) { return a.Status === 'sending'; })) {
        throw Errors.make('ANNOUNCEMENT_RUNNING', 'Another announcement is still being sent. Wait until it finishes or cancel it.');
      }
      if (topic && anns.some(function (a) { return a.Topic === topic && a.Status !== 'cancelled'; })) {
        throw Errors.make('ALREADY_ANNOUNCED', 'This subject has already been announced to students.');
      }
      var list = recipients();
      if (!list.length) throw Errors.badRequest('No students have email updates turned on.');
      ensureTrigger(); // before queuing, so a missing permission leaves nothing half-done
      var id = 'n_' + Security.randomHex(5), now = new Date();
      Db.insert(ANN, { AnnouncementId: id, CreatedAt: now, CreatedBy: admin.Email, Topic: topic, Title: title, Message: message,
        Status: 'sending', Recipients: list.length, Sent: 0, Failed: 0, Skipped: 0, FinishedAt: '' });
      Db.insertMany(OUT, list.map(function (u) {
        return { AnnouncementId: id, UserId: u.UserId, Name: u.Name, Email: u.Email, Status: 'queued', QueuedAt: now, SentAt: '', Error: '' };
      }));
      return { id: id, recipients: list.length };
    });
    Db.audit(admin.Email, 'ANNOUNCEMENT_QUEUED', created.id + ' · ' + created.recipients + ' recipients · ' + title);
    return { announcement: created, quota: quota(), runEveryMinutes: A.RUN_EVERY_MINUTES };
  }

  function cancel(req) {
    var admin = Auth.requireAdmin(req);
    var id = String(req.id || '');
    var stopped = Db.withLock(function () {
      var a = Db.find(ANN, function (x) { return x.AnnouncementId === id; });
      if (!a) throw Errors.notFound('Announcement not found.');
      if (a.Status !== 'sending') throw Errors.badRequest('Only an announcement that is still sending can be cancelled.');
      var n = 0;
      Db.all(OUT).forEach(function (o) {
        if (o.AnnouncementId === id && o.Status === 'queued') { Db.update(OUT, o._row, { Status: 'cancelled' }); n++; }
      });
      Db.update(ANN, a._row, { Status: 'cancelled', FinishedAt: new Date() });
      return n;
    });
    if (!Db.all(ANN).some(function (a) { return a.Status === 'sending'; })) removeTrigger();
    Db.audit(admin.Email, 'ANNOUNCEMENT_CANCELLED', id + ' · ' + stopped + ' not sent');
    return { cancelled: stopped };
  }

  return { status: status, sendTest: sendTest, announce: announce, cancel: cancel, run: run, compose: compose, draftFor: draftFor };
})();

/** Time-driven trigger entry point. Installed by an announcement; removes itself when the Outbox is empty. */
function processOutbox() {
  return Notify.run();
}
