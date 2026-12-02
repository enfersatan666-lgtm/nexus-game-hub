#!/usr/bin/env node
// Builds the static site into site/dist: copies site files and renders ../legal/*.md to dist/legal/*.html.
// Node 20, no dependencies. Env (optional): LEGAL_OPERATOR_NAME, LEGAL_OPERATOR_ADDRESS, LEGAL_CONTACT_EMAIL,
// LEGAL_OPERATOR_STATUS, LEGAL_SIRET, LEGAL_VAT_NOTE, LEGAL_GOVERNING_LAW. Set LEGAL_DIR to override ../legal.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, 'dist');
const legalDir = process.env.LEGAL_DIR || path.join(here, '..', 'legal');
const VARS = ['LEGAL_OPERATOR_NAME', 'LEGAL_OPERATOR_ADDRESS', 'LEGAL_CONTACT_EMAIL', 'LEGAL_OPERATOR_STATUS', 'LEGAL_SIRET', 'LEGAL_VAT_NOTE', 'LEGAL_GOVERNING_LAW'];
const MISSING = '[to be completed]';

export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function safeUrl(u) {
  const url = u.replace(/&amp;/g, '&').trim();
  // allow http(s), mailto, relative paths and anchors; block javascript:, data:, etc.
  if (/^(https?:|mailto:|#|\.{0,2}\/|[\w.\-/]+(\.html)?(#.*)?$)/i.test(url) && !/^\s*(javascript|data|vbscript):/i.test(url)) return url;
  return null;
}

function inline(raw) {
  let s = esc(raw);
  s = s.replace(/`([^`]+)`/g, '<code>$1</code>');
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, text, url) => {
    const u = safeUrl(url);
    if (!u) return text;
    const ext = /^https?:/i.test(u) ? ' rel="noopener noreferrer"' : '';
    return `<a href="${esc(u)}"${ext}>${text}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/__([^_]+)__/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*\w])\*([^*\s][^*]*)\*(?!\*)/g, '$1<em>$2</em>').replace(/(^|[^_\w])_([^_\s][^_]*)_(?![_\w])/g, '$1<em>$2</em>');
  return s;
}

export function renderMarkdown(md) {
  const lines = md.replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let para = [], list = null;
  const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
  const flushList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const line of lines) {
    let m;
    if (!line.trim()) { flushPara(); flushList(); continue; }
    if ((m = /^(#{1,4})\s+(.*?)\s*#*$/.exec(line))) {
      flushPara(); flushList();
      out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`);
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flushPara(); flushList(); out.push('<hr>');
    } else if ((m = /^\s*[-*+]\s+(.*)$/.exec(line))) {
      flushPara(); if (list !== 'ul') { flushList(); out.push('<ul>'); list = 'ul'; }
      out.push(`<li>${inline(m[1])}</li>`);
    } else if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(line))) {
      flushPara(); if (list !== 'ol') { flushList(); out.push('<ol>'); list = 'ol'; }
      out.push(`<li>${inline(m[1])}</li>`);
    } else {
      flushList(); para.push(line.trim());
    }
  }
  flushPara(); flushList();
  return out.join('\n');
}

export function fillPlaceholders(html, env = process.env) {
  const val = (k) => (VARS.includes(k) && env[k] && env[k].trim() ? env[k].trim() : null);
  // inside attributes: plain text only (no markup)
  html = html.replace(/href="([^"]*)"/g, (m, v) => `href="${v.replace(/\{\{([A-Z_]+)\}\}/g, (mm, k) => { const x = val(k); return x ? esc(x) : 'to-be-completed'; })}"`);
  return html.replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => {
    const x = val(k);
    return x ? esc(x) : `<mark>${MISSING}</mark>`;
  });
}

const FONTS = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&family=Space+Grotesk:wght@500;700&display=swap';
const LINKS = [['terms', 'Terms'], ['privacy', 'Privacy'], ['guidelines', 'Community guidelines'], ['refunds', 'Refunds']];
// Source file name (legal/*.md) -> page slug used by the site links and by the app routes (/legal/:doc)
const SLUGS = { 'terms-of-service': 'terms', 'privacy-policy': 'privacy', 'community-guidelines': 'guidelines', 'refund-policy': 'refunds' };

function page(title, body) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; base-uri 'none'; form-action 'none'">
<title>${esc(title)} - Nexus</title>
<meta name="color-scheme" content="dark">
<meta name="theme-color" content="#070b0d">
<link rel="icon" href="../favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="${FONTS}">
<link rel="stylesheet" href="../style.css">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap">
  <a class="brand" href="../"><img src="../favicon.svg" alt="" width="28" height="28">Nexus</a>
  <nav class="main" aria-label="Main"><a href="../#features">Features</a><a href="../#pricing">Pricing</a><a href="../#faq">FAQ</a></nav>
</div></header>
<main id="main"><article class="wrap legal">
${body}
</article></main>
<footer><div class="wrap">
  <div><strong>Nexus</strong><br>A free chat app for your community.</div>
  <nav aria-label="Legal and links"><ul>
${LINKS.map(([f, t]) => `    <li><a href="${f}.html">${t}</a></li>`).join('\n')}
    <li><a href="https://github.com/enfersatan666-lgtm/nexus-game-hub">GitHub</a></li>
  </ul></nav>
</div></footer>
</body>
</html>
`;
}

function main() {
  fs.rmSync(dist, { recursive: true, force: true });
  fs.mkdirSync(dist, { recursive: true });
  for (const f of fs.readdirSync(here)) {
    if (['dist', 'build.mjs', 'node_modules'].includes(f) || f.startsWith('.')) continue;
    fs.cpSync(path.join(here, f), path.join(dist, f), { recursive: true });
  }
  if (!fs.existsSync(legalDir)) {
    console.warn(`warning: ${legalDir} not found - legal pages not generated`);
    return;
  }
  fs.mkdirSync(path.join(dist, 'legal'), { recursive: true });
  const mds = fs.readdirSync(legalDir).filter((f) => f.endsWith('.md') && !/^readme/i.test(f));
  for (const f of mds) {
    const base = f.replace(/\.md$/, '');
    const name = SLUGS[base] || base;
    const body = fillPlaceholders(renderMarkdown(fs.readFileSync(path.join(legalDir, f), 'utf8')));
    const title = (/<h1>(.*?)<\/h1>/.exec(body)?.[1] || name).replace(/<[^>]*>/g, '');
    fs.writeFileSync(path.join(dist, 'legal', `${name}.html`), page(title, body));
    console.log(`legal/${name}.html`);
  }
  const have = new Set(mds.map((f) => { const b = f.replace(/\.md$/, ''); return SLUGS[b] || b; }));
  for (const [f] of LINKS) if (!have.has(f)) console.warn(`warning: legal page "${f}" missing (expected from legal/*.md) - footer link will 404`);
  const unfilled = VARS.filter((k) => !process.env[k]?.trim());
  if (unfilled.length) console.warn(`note: unset legal variables (shown as "${MISSING}"): ${unfilled.join(', ')}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
