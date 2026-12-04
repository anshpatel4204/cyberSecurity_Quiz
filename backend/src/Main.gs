/**
 * Main.gs: web app entry points and the action router.
 *
 * The front end sends POST requests with a JSON body: { "action": "auth.login", ...fields }.
 * Every response is JSON: { ok: true, data: {...} } or { ok: false, error: { code, message } }.
 */
var ROUTES = {
  'auth.registerStart': function (r) { return Auth.registerStart(r); },
  'auth.registerVerify': function (r) { return Auth.registerVerify(r); },
  'auth.resendCode': function (r) { return Auth.resendCode(r); },
  'auth.login': function (r) { return Auth.login(r); },
  'auth.forgotStart': function (r) { return Auth.forgotStart(r); },
  'auth.forgotVerify': function (r) { return Auth.forgotVerify(r); },

  'user.me': function (r) { return Users.me(r); },
  'user.updateProfile': function (r) { return Users.updateProfile(r); },
  'user.updatePreferences': function (r) { return Users.updatePreferences(r); },
  'study.book': function (r) { return Study.book(r); },
  'study.pdf': function (r) { return Study.pdf(r); },
  'user.changePassword': function (r) { return Users.changePassword(r); },

  'quiz.catalog': function (r) { return Quiz.catalog(r); },
  'quiz.start': function (r) { return Quiz.start(r); },
  'quiz.submit': function (r) { return Quiz.submit(r); },
  'quiz.history': function (r) { return Quiz.history(r); },
  'quiz.review': function (r) { return Quiz.review(r); },

  'admin.overview': function (r) { return Admin.overview(r); },
  'admin.students': function (r) { return Admin.students(r); },
  'admin.student': function (r) { return Admin.student(r); },
  'admin.attempts': function (r) { return Admin.attempts(r); },
  'admin.questions': function (r) { return Admin.questions(r); },
  'admin.setStatus': function (r) { return Admin.setStatus(r); },
  'admin.announcements': function (r) { return Notify.status(r); },
  'admin.announceTest': function (r) { return Notify.sendTest(r); },
  'admin.announce': function (r) { return Notify.announce(r); },
  'admin.announceCancel': function (r) { return Notify.cancel(r); }
};

function doGet() {
  return respond_({ ok: true, data: { service: CONFIG.APP_NAME, version: CONFIG.VERSION } });
}

function doPost(e) {
  try {
    var body = e && e.postData && e.postData.contents;
    if (!body || body.length > 100000) throw Errors.badRequest();
    var req;
    try { req = JSON.parse(body); } catch (parseError) { throw Errors.badRequest(); }
    if (!req || typeof req !== 'object') throw Errors.badRequest();
    var handler = ROUTES[req.action];
    if (!handler) throw Errors.notFound('Unknown action.');
    return respond_({ ok: true, data: handler(req) });
  } catch (err) {
    if (err && err.isAppError) return respond_({ ok: false, error: { code: err.code, message: err.message } });
    console.error(err && err.stack ? err.stack : err);
    return respond_({ ok: false, error: { code: 'SERVER_ERROR', message: 'Something went wrong. Please try again.' } });
  }
}

function respond_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
