/**
 * Errors.gs: errors that are safe to show to the user carry a code and a message.
 * Anything else is logged and reported as a generic server error.
 */
var Errors = (function () {
  function make(code, message, status) {
    var e = new Error(message);
    e.isAppError = true;
    e.code = code;
    return e;
  }
  return {
    make: make,
    badRequest: function (msg) { return make('BAD_REQUEST', msg || 'Invalid request.'); },
    auth: function (msg) { return make('AUTH_REQUIRED', msg || 'Please log in to continue.'); },
    forbidden: function (msg) { return make('FORBIDDEN', msg || 'You do not have access to this.'); },
    notFound: function (msg) { return make('NOT_FOUND', msg || 'Not found.'); },
    rateLimited: function (msg) { return make('RATE_LIMITED', msg || 'Too many requests. Please wait and try again.'); },
    busy: function () { return make('BUSY', 'The server is busy. Please try again in a moment.'); },
    server: function (msg) { return make('SERVER_ERROR', msg || 'Something went wrong. Please try again.'); }
  };
})();
