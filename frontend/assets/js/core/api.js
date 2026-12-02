// api.js: every call to the Apps Script backend goes through here.
import { CONFIG } from '../config.js';
import { session } from './session.js';
import { goToLogin } from './router.js';

export class ApiError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const SESSION_ERRORS = new Set(['AUTH_REQUIRED', 'ACCOUNT_BLOCKED']);

/**
 * api('quiz.catalog') -> data
 * Sends the session token automatically unless { auth: false }.
 * Uses text/plain so the browser does not send a CORS preflight (Apps Script cannot answer one).
 */
export async function api(action, payload = {}, { auth = true } = {}) {
  if (!CONFIG.API_URL) {
    throw new ApiError('NOT_CONFIGURED', 'This site is not connected to its server yet. Set API_URL in assets/js/config.js.');
  }
  const body = { action, ...payload };
  if (auth) body.token = session.token;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CONFIG.REQUEST_TIMEOUT_MS);
  let response;
  try {
    response = await fetch(CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      signal: controller.signal,
      redirect: 'follow'
    });
  } catch (err) {
    throw new ApiError('NETWORK', err.name === 'AbortError'
      ? 'The server took too long to answer. Please try again.'
      : 'Could not reach the server. Check your internet connection and try again.');
  } finally {
    clearTimeout(timer);
  }

  let json;
  try { json = await response.json(); } catch {
    throw new ApiError('BAD_RESPONSE', 'The server sent an unexpected response. Please try again.');
  }
  if (!json || !json.ok) {
    const error = new ApiError(json?.error?.code || 'ERROR', json?.error?.message || 'Request failed.');
    if (auth && SESSION_ERRORS.has(error.code)) {
      session.clear();
      goToLogin();
    }
    throw error;
  }
  return json.data;
}
