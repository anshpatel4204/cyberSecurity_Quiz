/**
 * Validate.gs: input rules and the email policy (allow-list + normalisation).
 */
var Validate = (function () {
  function str(v, max) {
    var s = String(v === undefined || v === null ? '' : v).trim();
    return max ? s.slice(0, max + 1) : s;
  }

  function name(v) {
    var s = str(v, 60).replace(/\s+/g, ' ');
    if (!/^[A-Za-z][A-Za-z .'-]{1,59}$/.test(s)) {
      throw Errors.badRequest('Enter your full name using letters only (2 to 60 characters).');
    }
    return s;
  }

  function password(v) {
    var s = String(v === undefined || v === null ? '' : v);
    if (s.length < CONFIG.AUTH.PASSWORD_MIN_LENGTH || s.length > 128) {
      throw Errors.badRequest('Password must be ' + CONFIG.AUTH.PASSWORD_MIN_LENGTH + ' to 128 characters long.');
    }
    if (!/[A-Za-z]/.test(s) || !/[0-9]/.test(s)) {
      throw Errors.badRequest('Password must contain at least one letter and one number.');
    }
    return s;
  }

  function otp(v) {
    var s = str(v, 6);
    if (!/^\d{6}$/.test(s)) throw Errors.badRequest('Enter the 6-digit code.');
    return s;
  }

  /**
   * Returns { email, key, domain } or throws.
   * key is the canonical form used to stop one inbox from opening many accounts:
   * for Gmail dots and "+tags" are removed; for other providers "+tags" are removed.
   */
  function email(v) {
    var s = str(v, 120).toLowerCase();
    if (s.length > 120 || !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(s)) {
      throw Errors.badRequest('Enter a valid email address.');
    }
    var at = s.lastIndexOf('@');
    var local = s.slice(0, at), domain = s.slice(at + 1);
    if (CONFIG.ALLOWED_EMAIL_DOMAINS.indexOf(domain) === -1) {
      throw Errors.make('EMAIL_NOT_ALLOWED',
        'Please use a Gmail, Outlook/Hotmail, Yahoo or iCloud address. Temporary or unknown email services are not allowed.');
    }
    var canonicalDomain = domain === 'googlemail.com' ? 'gmail.com' : domain;
    var canonicalLocal = local.split('+')[0];
    if (canonicalDomain === 'gmail.com') canonicalLocal = canonicalLocal.replace(/\./g, '');
    if (!canonicalLocal) throw Errors.badRequest('Enter a valid email address.');
    return { email: s, key: canonicalLocal + '@' + canonicalDomain, domain: domain };
  }

  function mask(emailAddr) {
    var p = String(emailAddr).split('@');
    var l = p[0];
    var shown = l.length <= 2 ? l.charAt(0) : l.slice(0, 2);
    return shown + '•••@' + p[1];
  }

  return { str: str, name: name, password: password, otp: otp, email: email, mask: mask };
})();
