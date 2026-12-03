/**
 * Auth.gs: one-time registration (email code), password login, password reset and sessions.
 */
var Otp = (function () {
  function cacheKey(purpose, emailKey) { return 'otp:' + purpose + ':' + emailKey; }
  function digest(code, emailKey) { return Security.sha256Hex(code + ':' + emailKey + ':' + Security.secret()); }

  // Stores a new code (only its hash) plus any data needed to finish the flow. Returns the code.
  function issue(purpose, emailKey, data) {
    var code = Security.randomOtp();
    var record = { h: digest(code, emailKey), tries: 0, data: data || {} };
    CacheService.getScriptCache().put(cacheKey(purpose, emailKey), JSON.stringify(record), CONFIG.OTP.VALID_SECONDS);
    return code;
  }

  function pending(purpose, emailKey) {
    var raw = CacheService.getScriptCache().get(cacheKey(purpose, emailKey));
    return raw ? JSON.parse(raw) : null;
  }

  // Returns the stored data when the code is right; throws otherwise.
  function consume(purpose, emailKey, code) {
    var cache = CacheService.getScriptCache();
    var key = cacheKey(purpose, emailKey);
    var record = pending(purpose, emailKey);
    if (!record) throw Errors.make('OTP_EXPIRED', 'This code has expired. Please request a new one.');
    if (record.tries >= CONFIG.OTP.MAX_VERIFY_TRIES) {
      cache.remove(key);
      throw Errors.make('OTP_EXPIRED', 'Too many wrong attempts. Please request a new code.');
    }
    if (!Security.safeEqual(record.h, digest(code, emailKey))) {
      record.tries++;
      cache.put(key, JSON.stringify(record), CONFIG.OTP.VALID_SECONDS);
      var left = CONFIG.OTP.MAX_VERIFY_TRIES - record.tries;
      throw Errors.make('OTP_WRONG', 'Incorrect code. ' + (left > 0 ? left + ' attempt(s) left.' : 'Please request a new code.'));
    }
    cache.remove(key);
    return record.data;
  }

  return { issue: issue, pending: pending, consume: consume };
})();

var Auth = (function () {
  var USERS = CONFIG.SHEETS.USERS;

  function findByKey(emailKey) { return Db.find(USERS, function (u) { return u.EmailKey === emailKey; }); }
  function findById(userId) { return Db.find(USERS, function (u) { return u.UserId === userId; }); }

  function publicUser(u) {
    return {
      id: u.UserId, name: u.Name, email: u.Email, role: u.Role, emailUpdates: Util.wantsEmails(u),
      createdAt: Util.iso(u.CreatedAt), lastLoginAt: Util.iso(u.LastLoginAt)
    };
  }

  function issueSession(u) {
    var now = Date.now();
    var token = Security.sign({ t: 's', uid: u.UserId, sv: Number(u.SessionVersion) || 0, iat: now,
      exp: now + CONFIG.AUTH.SESSION_DAYS * 86400000 });
    return { token: token, user: publicUser(u) };
  }

  /** Resolves the logged-in user from a session token, or throws AUTH_REQUIRED. */
  function requireUser(req) {
    var p = Security.verify(req.token);
    if (!p || p.t !== 's') throw Errors.auth('Your session has expired. Please log in again.');
    var u = findById(p.uid);
    if (!u || (Number(u.SessionVersion) || 0) !== p.sv) throw Errors.auth('Your session has expired. Please log in again.');
    if (u.Status !== 'active') throw Errors.make('ACCOUNT_BLOCKED', 'Your account has been blocked. Contact the administrator.');
    return u;
  }

  function requireAdmin(req) {
    var u = requireUser(req);
    if (u.Role !== 'admin') throw Errors.forbidden();
    return u;
  }

  // Step 1 of registration: validate, hash the password and email a code. Nothing is saved yet.
  function registerStart(req) {
    var name = Validate.name(req.name);
    var em = Validate.email(req.email);
    var password = Validate.password(req.password);
    if (findByKey(em.key)) {
      throw Errors.make('ACCOUNT_EXISTS', 'An account with this email already exists. Please log in instead.');
    }
    Mail.ensureCanSend(em.key);
    var pw = Security.hashPassword(password);
    var code = Otp.issue('register', em.key, { name: name, email: em.email, salt: pw.salt, hash: pw.hash });
    Mail.sendCode(em.email, name, code, 'register');
    Db.audit(em.email, 'REGISTER_CODE_SENT');
    return { maskedEmail: Validate.mask(em.email), expiresInSeconds: CONFIG.OTP.VALID_SECONDS };
  }

  // Step 2: check the code and create the account.
  function registerVerify(req) {
    var em = Validate.email(req.email);
    var code = Validate.otp(req.code);
    var data = Otp.consume('register', em.key, code);
    var user = Db.withLock(function () {
      if (findByKey(em.key)) {
        throw Errors.make('ACCOUNT_EXISTS', 'An account with this email already exists. Please log in instead.');
      }
      var now = new Date();
      var u = {
        UserId: 'u_' + Security.randomHex(6),
        Name: data.name, Email: data.email, EmailKey: em.key,
        Role: CONFIG.ADMIN_EMAILS.map(function (x) { return String(x).toLowerCase(); }).indexOf(data.email) >= 0 ? 'admin' : 'student',
        Status: 'active', PasswordHash: data.hash, PasswordSalt: data.salt, SessionVersion: 1,
        FailedLogins: 0, LockedUntil: '', CreatedAt: now, LastLoginAt: now, EmailUpdates: 'on'
      };
      Db.insert(USERS, u);
      return u;
    });
    Db.audit(user.Email, 'REGISTERED');
    return issueSession(user);
  }

  function resendCode(req) {
    var em = Validate.email(req.email);
    var purpose = req.purpose === 'reset' ? 'reset' : 'register';
    if (purpose === 'reset') return forgotStart(req);
    var pend = Otp.pending('register', em.key);
    if (!pend) throw Errors.make('OTP_EXPIRED', 'Your sign-up has expired. Please fill in the form again.');
    Mail.ensureCanSend(em.key);
    var code = Otp.issue('register', em.key, pend.data);
    Mail.sendCode(em.email, pend.data.name, code, 'register');
    return { maskedEmail: Validate.mask(em.email), expiresInSeconds: CONFIG.OTP.VALID_SECONDS };
  }

  function login(req) {
    var em;
    try { em = Validate.email(req.email); } catch (e) { throw Errors.make('LOGIN_FAILED', 'Incorrect email or password.'); }
    var password = String(req.password || '');
    if (!RateLimit.allow('login:' + em.key, 20, 600)) throw Errors.rateLimited();
    var u = findByKey(em.key);
    if (!u) {
      Security.pbkdf2(password, '00', CONFIG.AUTH.PBKDF2_ITERATIONS); // same timing as a real check
      throw Errors.make('LOGIN_FAILED', 'Incorrect email or password.');
    }
    if (u.Status !== 'active') throw Errors.make('ACCOUNT_BLOCKED', 'Your account has been blocked. Contact the administrator.');
    var lockedUntil = u.LockedUntil ? new Date(u.LockedUntil).getTime() : 0;
    if (lockedUntil > Date.now()) {
      var mins = Math.ceil((lockedUntil - Date.now()) / 60000);
      throw Errors.make('ACCOUNT_LOCKED', 'Too many wrong passwords. Try again in ' + mins + ' minute(s) or reset your password.');
    }
    if (!Security.checkPassword(password, u.PasswordSalt, u.PasswordHash)) {
      var fails = (Number(u.FailedLogins) || 0) + 1;
      var fields = { FailedLogins: fails };
      if (fails >= CONFIG.AUTH.MAX_FAILED_LOGINS) {
        fields.FailedLogins = 0;
        fields.LockedUntil = new Date(Date.now() + CONFIG.AUTH.LOCK_MINUTES * 60000);
        Db.audit(u.Email, 'ACCOUNT_LOCKED');
      }
      Db.withLock(function () { Db.update(USERS, u._row, fields); });
      throw Errors.make('LOGIN_FAILED', 'Incorrect email or password.');
    }
    var now = new Date();
    Db.withLock(function () { Db.update(USERS, u._row, { FailedLogins: 0, LockedUntil: '', LastLoginAt: now }); });
    u.LastLoginAt = now;
    Db.audit(u.Email, 'LOGIN');
    return issueSession(u);
  }

  // Always answers the same way, so the form does not reveal which emails are registered.
  function forgotStart(req) {
    var em = Validate.email(req.email);
    var u = findByKey(em.key);
    if (u && u.Status === 'active') {
      Mail.ensureCanSend(em.key);
      var code = Otp.issue('reset', em.key, { uid: u.UserId });
      Mail.sendCode(u.Email, u.Name, code, 'reset');
      Db.audit(u.Email, 'RESET_CODE_SENT');
    }
    return { maskedEmail: Validate.mask(em.email), expiresInSeconds: CONFIG.OTP.VALID_SECONDS };
  }

  function forgotVerify(req) {
    var em = Validate.email(req.email);
    var code = Validate.otp(req.code);
    var password = Validate.password(req.password);
    var data = Otp.consume('reset', em.key, code);
    var u = findById(data.uid);
    if (!u) throw Errors.notFound('Account not found.');
    var pw = Security.hashPassword(password);
    var sv = (Number(u.SessionVersion) || 0) + 1;
    Db.withLock(function () {
      Db.update(USERS, u._row, { PasswordHash: pw.hash, PasswordSalt: pw.salt, SessionVersion: sv,
        FailedLogins: 0, LockedUntil: '', LastLoginAt: new Date() });
    });
    u.SessionVersion = sv;
    Db.audit(u.Email, 'PASSWORD_RESET');
    return issueSession(u);
  }

  return {
    findById: findById, publicUser: publicUser, issueSession: issueSession,
    requireUser: requireUser, requireAdmin: requireAdmin,
    registerStart: registerStart, registerVerify: registerVerify, resendCode: resendCode,
    login: login, forgotStart: forgotStart, forgotVerify: forgotVerify
  };
})();
