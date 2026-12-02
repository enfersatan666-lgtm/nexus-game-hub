/**
 * GIF search over the Tenor v2 or GIPHY public API. Only active when a key is configured through
 * VITE_GIPHY_API_KEY / VITE_TENOR_API_KEY (never hard-coded). Without a key the GIF button is hidden.
 */

export type GifProvider = 'giphy' | 'tenor';

export interface GifConfig { provider: GifProvider; key: string }

export interface GifResult {
  id: string;
  /** Small animated preview for the grid. */
  preview: string;
  /** URL inserted into the message (direct .gif, rendered inline as an embed). */
  url: string;
  width: number;
  height: number;
  title: string;
}

/** GIPHY wins when both keys are set. */
export function getGifConfig(env: { VITE_GIPHY_API_KEY?: string; VITE_TENOR_API_KEY?: string }): GifConfig | null {
  const giphy = env.VITE_GIPHY_API_KEY?.trim();
  if (giphy) return { provider: 'giphy', key: giphy };
  const tenor = env.VITE_TENOR_API_KEY?.trim();
  if (tenor) return { provider: 'tenor', key: tenor };
  return null;
}

export const GIF_PAGE_SIZE = 24;

export function buildGifUrl(config: GifConfig, query: string, limit: number = GIF_PAGE_SIZE): string {
  const q = query.trim().slice(0, 60);
  const p = new URLSearchParams();
  if (config.provider === 'giphy') {
    p.set('api_key', config.key);
    p.set('limit', String(limit));
    p.set('rating', 'pg-13');
    if (q) p.set('q', q);
    return `https://api.giphy.com/v1/gifs/${q ? 'search' : 'trending'}?${p.toString()}`;
  }
  p.set('key', config.key);
  p.set('client_key', 'nexus');
  p.set('limit', String(limit));
  p.set('contentfilter', 'medium');
  p.set('media_filter', 'gif,tinygif');
  if (q) p.set('q', q);
  return `https://tenor.googleapis.com/v2/${q ? 'search' : 'featured'}?${p.toString()}`;
}

const isHttps = (v: unknown): v is string => typeof v === 'string' && v.startsWith('https://');
const num = (v: unknown, fallback: number): number => {
  const n = typeof v === 'string' ? parseInt(v, 10) : typeof v === 'number' ? v : NaN;
  return Number.isFinite(n) && n > 0 ? n : fallback;
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' ? (v as Json) : {});

/** Normalizes a provider response; unknown shapes yield []. */
export function parseGifResponse(provider: GifProvider, body: unknown): GifResult[] {
  const out: GifResult[] = [];
  if (provider === 'giphy') {
    const list = obj(body).data;
    if (!Array.isArray(list)) return out;
    for (const item of list) {
      const i = obj(item);
      const images = obj(i.images);
      const original = obj(images.original);
      const small = obj(images.fixed_width_small ?? images.fixed_height_small ?? images.fixed_width);
      const url = original.url;
      const preview = small.url ?? url;
      if (typeof i.id !== 'string' || !isHttps(url) || !isHttps(preview)) continue;
      out.push({
        id: i.id, preview, url, width: num(small.width, 200), height: num(small.height, 150),
        title: typeof i.title === 'string' && i.title ? i.title : 'GIF',
      });
    }
    return out;
  }
  const list = obj(body).results;
  if (!Array.isArray(list)) return out;
  for (const item of list) {
    const i = obj(item);
    const formats = obj(i.media_formats);
    const gif = obj(formats.gif);
    const tiny = obj(formats.tinygif);
    const url = gif.url;
    const preview = tiny.url ?? url;
    if (typeof i.id !== 'string' || !isHttps(url) || !isHttps(preview)) continue;
    const dims = Array.isArray(tiny.dims) ? tiny.dims : [];
    out.push({
      id: i.id, preview, url, width: num(dims[0], 200), height: num(dims[1], 150),
      title: typeof i.content_description === 'string' && i.content_description ? i.content_description : 'GIF',
    });
  }
  return out;
}
