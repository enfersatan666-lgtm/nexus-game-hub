/**
 * "Remember me" support.
 *
 * Supabase persists the session in localStorage. When the user logs in with
 * "Remember me" unchecked we store a flag, plus a *session cookie* (no expiry,
 * shared by all tabs, dropped when the browser closes). On the next page load,
 * if the flag says "don't remember" and the session cookie is gone, the browser
 * was restarted: the stored Supabase session is purged before the client reads it.
 *
 * This module must be imported before the Supabase client is created.
 */
const FLAG_KEY = 'nexus.remember';
const COOKIE = 'nexus_session_alive';

function hasAliveCookie(): boolean {
  try {
    return document.cookie.split(';').some(c => c.trim().startsWith(`${COOKIE}=`));
  } catch {
    return true;
  }
}

function setAliveCookie() {
  try {
    document.cookie = `${COOKIE}=1; path=/; SameSite=Lax`;
  } catch {
    /* ignore */
  }
}

export function setRememberChoice(remember: boolean) {
  try {
    localStorage.setItem(FLAG_KEY, remember ? '1' : '0');
  } catch {
    /* ignore */
  }
  setAliveCookie();
}

export function getRememberChoice(): boolean {
  try {
    return localStorage.getItem(FLAG_KEY) !== '0';
  } catch {
    return true;
  }
}

function purgeStoredSession() {
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && /^sb-.*-auth-token/.test(k)) keys.push(k);
    }
    keys.forEach(k => localStorage.removeItem(k));
    localStorage.removeItem(FLAG_KEY);
  } catch {
    /* ignore */
  }
}

// Runs once at import time.
try {
  if (localStorage.getItem(FLAG_KEY) === '0') {
    if (!hasAliveCookie()) purgeStoredSession();
    else setAliveCookie();
  }
} catch {
  /* storage unavailable */
}
