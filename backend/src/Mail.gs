/**
 * Mail.gs: verification-code emails and simple cache-based rate limits.
 */
var RateLimit = (function () {
  // Counts hits for `key` inside a fixed window. Returns false once `limit` is reached.
  function allow(key, limit, windowSeconds) {
    var cache = CacheService.getScriptCache();
    var bucket = Math.floor(Date.now() / 1000 / windowSeconds);
    var k = 'rl:' + key + ':' + bucket;
    var n = parseInt(cache.get(k) || '0', 10);
    if (n >= limit) return false;
    cache.put(k, String(n + 1), windowSeconds + 60);
    return true;
  }
  return { allow: allow };
})();

var Mail = (function () {
  var PURPOSE_TEXT = {
    register: { subject: 'Verify your email', line: 'Use this code to finish creating your account.' },
    reset: { subject: 'Reset your password', line: 'Use this code to set a new password.' }
  };

  function ensureCanSend(emailKey) {
    if (!RateLimit.allow('otp-email:' + emailKey, CONFIG.OTP.PER_EMAIL_PER_10_MIN, 600)) {
      throw Errors.rateLimited('Too many codes requested for this email. Please wait 10 minutes.');
    }
    if (!RateLimit.allow('otp-global', CONFIG.OTP.GLOBAL_PER_HOUR, 3600)) {
      throw Errors.rateLimited('Too many sign-ups right now. Please try again in a little while.');
    }
    if (MailApp.getRemainingDailyQuota() < 1) {
      throw Errors.make('MAIL_QUOTA', 'The daily email limit has been reached. Please try again tomorrow.');
    }
  }

  function sendCode(to, name, code, purpose) {
    var t = PURPOSE_TEXT[purpose];
    var minutes = Math.round(CONFIG.OTP.VALID_SECONDS / 60);
    var safeName = String(name || '').replace(/[<>&"']/g, '');
    var html =
      '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:460px;margin:auto;padding:24px;color:#12172b">' +
      '<h2 style="margin:0 0 4px;color:#2c56e8">' + CONFIG.APP_NAME + '</h2>' +
      '<p style="margin:0 0 18px;color:#5a6479">' + t.subject + '</p>' +
      '<p>Hi ' + (safeName || 'there') + ',</p><p>' + t.line + '</p>' +
      '<p style="font-size:30px;font-weight:700;letter-spacing:8px;margin:18px 0">' + code + '</p>' +
      '<p style="color:#5a6479">The code expires in ' + minutes + ' minutes. If you did not request it, you can ignore this email.</p>' +
      '</div>';
    MailApp.sendEmail({
      to: to,
      subject: CONFIG.APP_NAME + ': ' + t.subject,
      name: CONFIG.APP_NAME,
      htmlBody: html,
      body: t.line + ' Code: ' + code + ' (expires in ' + minutes + ' minutes).'
    });
  }

  return { ensureCanSend: ensureCanSend, sendCode: sendCode };
})();
