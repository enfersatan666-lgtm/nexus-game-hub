/** Pure helpers deciding which embeds a message gets (no React, no network). */

export const MAX_EMBEDS_PER_MESSAGE = 2;

export type Embed =
  | { type: 'image'; url: string; src: string; animated: boolean }
  | { type: 'youtube'; url: string; id: string; thumbnail: string }
  | { type: 'link'; url: string };

/** Removes fenced code blocks and inline code spans (URLs inside them are never embedded). */
export function stripCode(content: string): string {
  return content
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/```[\s\S]*$/, ' ') // an unterminated fence swallows the rest
    .replace(/`[^`\n]*`/g, ' ');
}

const URL_RE = /<?https?:\/\/[^\s<>"'`]+>?/gi;
const TRAILING = /[.,;:!?'"*_~]+$/;

/** Drops closing brackets that have no opener inside the URL ("(see https://a.com/x)" -> "https://a.com/x"). */
function trimTrailing(url: string): string {
  let out = url;
  for (;;) {
    const before = out;
    out = out.replace(TRAILING, '');
    const last = out[out.length - 1];
    const opener = last === ')' ? '(' : last === ']' ? '[' : last === '}' ? '{' : '';
    if (opener && out.split(last).length > out.split(opener).length) out = out.slice(0, -1);
    if (out === before) return out;
  }
}

/**
 * http(s) URLs of a message in order of appearance, without duplicates. URLs in code, and URLs wrapped in
 * angle brackets (<https://example.com>, the "no embed" convention), are skipped.
 */
export function extractUrls(content: string): string[] {
  const text = stripCode(content);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const match of text.matchAll(URL_RE)) {
    const raw = match[0];
    if (raw.startsWith('<') && raw.endsWith('>')) continue;
    const url = trimTrailing(raw.replace(/^</, '').replace(/>$/, ''));
    try {
      const u = new URL(url);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
    } catch {
      continue;
    }
    if (!seen.has(url)) { seen.add(url); out.push(url); }
  }
  return out;
}

const IMAGE_EXT = /\.(png|jpe?g|webp|gif)$/i;
const YT_ID = /^[A-Za-z0-9_-]{11}$/;
const GIPHY_ID = /^[A-Za-z0-9]{5,30}$/;

function youtubeId(u: URL): string | null {
  const host = u.hostname.toLowerCase().replace(/^(www\.|m\.|music\.)/, '');
  let id: string | null = null;
  if (host === 'youtu.be') id = u.pathname.split('/')[1] ?? null;
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const parts = u.pathname.split('/').filter(Boolean);
    if (parts[0] === 'watch') id = u.searchParams.get('v');
    else if (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live' || parts[0] === 'v') id = parts[1] ?? null;
  }
  return id && YT_ID.test(id) ? id : null;
}

function giphyId(u: URL): string | null {
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (host !== 'giphy.com') return null;
  const parts = u.pathname.split('/').filter(Boolean);
  let candidate: string | undefined;
  if (parts[0] === 'gifs' && parts[1]) candidate = parts[parts.length - 1].split('-').pop();
  else if ((parts[0] === 'media' || parts[0] === 'embed') && parts[1]) candidate = parts[1];
  return candidate && GIPHY_ID.test(candidate) ? candidate : null;
}

/** What a single URL renders as, or null when it is not a usable http(s) URL. */
export function classifyEmbed(rawUrl: string): Embed | null {
  let u: URL;
  try { u = new URL(rawUrl); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (u.username || u.password) return null;
  const secure = u.protocol === 'https:';

  if (secure && IMAGE_EXT.test(u.pathname)) {
    return { type: 'image', url: rawUrl, src: u.href, animated: /\.gif$/i.test(u.pathname) };
  }
  const gif = secure ? giphyId(u) : null;
  if (gif) return { type: 'image', url: rawUrl, src: `https://media.giphy.com/media/${gif}/giphy.gif`, animated: true };
  const yt = youtubeId(u);
  if (yt) return { type: 'youtube', url: rawUrl, id: yt, thumbnail: `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` };
  return { type: 'link', url: rawUrl };
}

const resource = (url: string): string => {
  try { const u = new URL(url); return `${u.origin}${u.pathname}`; } catch { return url; }
};

/**
 * Embeds of a message: at most `max`, in order, skipping URLs that point at one of the message's own attachments.
 * `skipLinkCards` keeps inline images / GIFs / YouTube but drops generic link cards (e.g. muted authors).
 */
export function selectEmbeds(
  content: string,
  attachmentUrls: readonly string[] = [],
  max: number = MAX_EMBEDS_PER_MESSAGE,
  skipLinkCards = false,
): Embed[] {
  const own = new Set(attachmentUrls.map(resource));
  const out: Embed[] = [];
  for (const url of extractUrls(content)) {
    if (out.length >= max) break;
    if (own.has(resource(url))) continue;
    const embed = classifyEmbed(url);
    if (!embed || (skipLinkCards && embed.type === 'link')) continue;
    out.push(embed);
  }
  return out;
}
