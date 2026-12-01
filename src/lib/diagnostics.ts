/**
 * Diagnostics: a small ring buffer of recent client-side problems (uncaught errors, unhandled rejections,
 * console.error calls, failed requests) and a plain-text report users can paste into a support chat.
 *
 * Privacy: request entries keep ONLY method + path + status (never query string, headers or bodies), and the whole
 * report goes through scrub() which masks emails, JWT-like tokens and API key / secret / Bearer strings.
 */

export const DIAGNOSTICS_CAPACITY = 100;

export type DiagKind = 'error' | 'rejection' | 'console' | 'request';

export interface DiagEvent {
  /** Epoch milliseconds. */
  t: number;
  kind: DiagKind;
  message: string;
}

declare const __APP_VERSION__: string | undefined;

/** App version injected by Vite from tauri.conf.json, with a safe fallback (tests, odd builds). */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : '0.1.x';

const MAX_MESSAGE_LENGTH = 500;

// ------------------------------------------------------------------ scrubbing

const SCRUB_RULES: [RegExp, string][] = [
  [/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [redacted]'],
  [/\b(?:sb_publishable_|sb_secret_|sk_(?:live_|test_)?|whsec_)[A-Za-z0-9_-]+/g, '[redacted-key]'],
  [/\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g, '[redacted-token]'],
  [/\b[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g, '[redacted-token]'],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g, '[redacted-email]'],
];

/** Masks emails, JWT-like tokens, `sb_publishable_` / `sk_` / `whsec_` keys and Bearer credentials. UUIDs are kept. */
export function scrub(text: string): string {
  return SCRUB_RULES.reduce((acc, [re, rep]) => acc.replace(re, rep), text);
}

/** Path only (no query, no hash); invitation codes and similar secrets in the path are masked. */
export function safePath(pathname: string): string {
  const path = pathname.split(/[?#]/)[0] || '/';
  return path.replace(/^\/(invite)\/[^/]+/i, '/$1/[code]');
}

/** Request URL reduced to its path, without origin, query string or hash. Never throws. */
export function pathOfUrl(input: string): string {
  try {
    return new URL(input, 'http://localhost').pathname;
  } catch {
    return safePath(input);
  }
}

// ------------------------------------------------------------------ ring buffer

const buffer: DiagEvent[] = [];

export function recordEvent(kind: DiagKind, message: string, t: number = Date.now()): void {
  buffer.push({ t, kind, message: scrub(String(message)).slice(0, MAX_MESSAGE_LENGTH) });
  if (buffer.length > DIAGNOSTICS_CAPACITY) buffer.splice(0, buffer.length - DIAGNOSTICS_CAPACITY);
}

export function getEvents(): readonly DiagEvent[] {
  return buffer.slice();
}

export function clearEvents(): void {
  buffer.length = 0;
}

function describe(value: unknown): string {
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && value !== null && 'message' in value) {
    const m = (value as { message?: unknown }).message;
    if (typeof m === 'string') return m;
  }
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

// ------------------------------------------------------------------ collectors

let installed = false;

/** Installs the collectors once. Original console.error / fetch behaviour is preserved. */
export function installDiagnostics(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  window.addEventListener('error', (e: ErrorEvent) => {
    recordEvent('error', e.message || describe(e.error));
  });
  window.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
    recordEvent('rejection', describe(e.reason));
  });

  const originalConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    try { recordEvent('console', args.map(describe).join(' ')); } catch { /* never break logging */ }
    originalConsoleError.apply(console, args as []);
  };

  if (typeof window.fetch === 'function') {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      let method = init?.method ?? (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET');
      method = method.toUpperCase();
      let path = '';
      try {
        const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request).url;
        path = pathOfUrl(raw);
      } catch { /* ignore */ }
      try {
        const res = await originalFetch(input, init);
        if (!res.ok) recordEvent('request', `${method} ${path} -> ${res.status}`);
        return res;
      } catch (err) {
        const aborted = err instanceof DOMException && err.name === 'AbortError';
        if (!aborted) recordEvent('request', `${method} ${path} -> network error`);
        throw err;
      }
    };
  }
}

// ------------------------------------------------------------------ report

export interface ReportContext {
  userAgent: string;
  viewport: string;
  online: boolean;
  locale: string;
  path: string;
  now: Date;
}

function currentContext(): ReportContext {
  const hasWindow = typeof window !== 'undefined';
  return {
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
    viewport: hasWindow ? `${window.innerWidth}x${window.innerHeight}` : 'unknown',
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    locale: typeof navigator !== 'undefined' ? navigator.language : 'unknown',
    path: hasWindow ? safePath(window.location.pathname) : '/',
    now: new Date(),
  };
}

/** Plain-text diagnostic report, fully scrubbed. `ctx` is injectable for tests. */
export function buildReport(ctx: Partial<ReportContext> = {}, events: readonly DiagEvent[] = buffer): string {
  const c = { ...currentContext(), ...ctx };
  const lines = [
    'Nexus diagnostic report',
    `Generated: ${c.now.toISOString()}`,
    `App version: ${APP_VERSION}`,
    `User agent: ${c.userAgent}`,
    `Viewport: ${c.viewport}`,
    `Online: ${c.online ? 'yes' : 'no'}`,
    `Locale: ${c.locale}`,
    `Route: ${safePath(c.path)}`,
    '',
    `Recent events (${events.length}, oldest first):`,
  ];
  if (events.length === 0) lines.push('  (none)');
  for (const ev of events) lines.push(`  ${new Date(ev.t).toISOString()} [${ev.kind}] ${ev.message}`);
  return scrub(lines.join('\n'));
}

/** Copies text to the clipboard, falling back to a hidden textarea + execCommand. Resolves true on success. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through to the textarea fallback */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
