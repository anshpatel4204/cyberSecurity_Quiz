// session.js: the logged-in user's token and profile, kept in localStorage.
const KEY = 'csfp.session.v1';

function read() {
  try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; }
}

export const session = {
  get token() { return read()?.token || ''; },
  get user() { return read()?.user || null; },
  get isLoggedIn() { return Boolean(read()?.token); },
  get isAdmin() { return read()?.user?.role === 'admin'; },
  save({ token, user }) {
    localStorage.setItem(KEY, JSON.stringify({ token, user, savedAt: Date.now() }));
  },
  updateUser(user) {
    const s = read();
    if (s) localStorage.setItem(KEY, JSON.stringify({ ...s, user }));
  },
  clear() {
    localStorage.removeItem(KEY);
    Object.keys(sessionStorage).filter((k) => k.startsWith('csfp.')).forEach((k) => sessionStorage.removeItem(k));
  }
};
