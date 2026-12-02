// layout.js: the page shell (top bar, navigation, footer) and route guards.
import { CONFIG } from '../config.js';
import { h, initials, mount } from '../core/dom.js';
import { session } from '../core/session.js';
import { url, goToLogin, go } from '../core/router.js';
import { confirmDialog } from './ui.js';

const halt = () => new Promise(() => {}); // never resolves: stops the page script while the browser navigates away

/** Use as `await requireUser()` at the top of a page. Sends visitors who are not logged in to the login page. */
export function requireUser() {
  if (!session.isLoggedIn) { goToLogin(); return halt(); }
  return Promise.resolve(session.user);
}

export async function requireAdmin() {
  const user = await requireUser();
  if (user.role !== 'admin') { go('dashboard'); return halt(); }
  return user;
}

export async function logout() {
  if (!(await confirmDialog('Log out?', 'You will need your email and password to log in again.', 'Log out'))) return;
  session.clear();
  window.location.replace(url('login'));
}

/**
 * Renders the app shell into #app and returns the <main> element for page content.
 * active: 'dashboard' | 'profile' | 'admin'
 */
export function shell({ active, title, narrow = false }) {
  const user = session.user;
  document.title = title ? `${title} · ${CONFIG.APP_NAME}` : CONFIG.APP_NAME;
  const links = [
    { key: 'dashboard', label: 'Dashboard', href: url('dashboard') },
    { key: 'profile', label: 'Profile', href: url('profile') }
  ];
  if (user?.role === 'admin') links.push({ key: 'admin', label: 'Admin', href: url('admin') });

  const nav = h('nav', { class: 'nav', 'aria-label': 'Main' },
    links.map((l) => h('a', { href: l.href, class: l.key === active ? 'active' : '', 'aria-current': l.key === active ? 'page' : null, text: l.label })));
  const main = h('main', { class: `main${narrow ? ' narrow' : ''}`, id: 'main' });

  mount(document.getElementById('app'),
    h('header', { class: 'topbar' }, h('div', { class: 'topbar-in' },
      h('a', { class: 'brand', href: url('dashboard') },
        h('img', { src: 'assets/img/logo.svg', alt: '' }),
        h('span', null, CONFIG.APP_NAME, h('small', { text: 'MCA Sem 3' }))),
      nav,
      h('div', { class: 'topbar-end' },
        h('button', { class: 'btn ghost sm menu-btn', 'aria-label': 'Menu', text: '☰', onClick: () => nav.classList.toggle('mobile-open') }),
        user ? h('a', { href: url('profile'), title: user.name, class: 'avatar', text: initials(user.name) }) : null,
        h('button', { class: 'btn sm', text: 'Log out', onClick: logout })))),
    main,
    h('footer', { class: 'footer', text: `${CONFIG.APP_NAME} · Practice portal for MCA students` }));
  return main;
}

export function pageHead({ title, subtitle, crumbs, actions }) {
  return h('div', { class: 'page-head' },
    h('div', null,
      crumbs ? h('div', { class: 'crumbs' }, crumbs.flatMap((c, i) => [i ? ' / ' : null, c.href ? h('a', { href: c.href, text: c.label }) : c.label])) : null,
      h('h1', { text: title }),
      subtitle ? h('p', { class: 'muted', text: subtitle }) : null),
    actions ? h('div', { class: 'row' }, actions) : null);
}
