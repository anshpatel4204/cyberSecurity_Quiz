// router.js: page URLs and query parameters in one place.
export const PAGES = Object.freeze({
  login: 'index.html',
  dashboard: 'dashboard.html',
  subject: 'subject.html',
  study: 'study.html',
  quiz: 'quiz.html',
  result: 'result.html',
  profile: 'profile.html',
  admin: 'admin.html'
});

export function url(page, params = {}) {
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null)).toString();
  return PAGES[page] + (qs ? `?${qs}` : '');
}

export function go(page, params) { window.location.href = url(page, params); }
export function param(name) { return new URLSearchParams(window.location.search).get(name); }

export function goToLogin() {
  const here = window.location.pathname.split('/').pop() + window.location.search;
  window.location.replace(url('login', here && !here.startsWith(PAGES.login) ? { next: here } : {}));
}

// Only allow redirects to our own pages after login.
export function safeNext(next) {
  if (!next || !/^[a-z]+\.html(\?[\w=&%.-]*)?$/i.test(next)) return PAGES.dashboard;
  return next;
}
