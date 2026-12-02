import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { safeHttpsUrl } from '@/lib/safeUrl';
import { checkUrl, type LinkPreviewData } from '@/lib/linkPreview';

/** Resolved previews (null = nothing to show) and requests in flight, shared by every message row. */
const cache = new Map<string, LinkPreviewData | null>();
const inflight = new Map<string, Promise<LinkPreviewData | null>>();
const MAX_CONCURRENT = 3;
let active = 0;
const waiting: (() => void)[] = [];

async function slot<T>(task: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT) await new Promise<void>(resolve => waiting.push(resolve));
  active += 1;
  try {
    return await task();
  } finally {
    active -= 1;
    waiting.shift()?.();
  }
}

function isPreview(value: unknown): value is LinkPreviewData {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return ['title', 'description', 'image_url', 'site_name'].every(k => v[k] === null || typeof v[k] === 'string');
}

/** Fetches (once per URL, concurrent callers share the request) the preview through the `link-preview` Edge Function. */
export function fetchLinkPreview(url: string): Promise<LinkPreviewData | null> {
  if (cache.has(url)) return Promise.resolve(cache.get(url) ?? null);
  const pending = inflight.get(url);
  if (pending) return pending;
  // Never bother the server with URLs it would refuse anyway (private hosts, odd ports...)
  if (!checkUrl(url).ok) { cache.set(url, null); return Promise.resolve(null); }
  const request = slot(async () => {
    try {
      const { data, error } = await supabase.functions.invoke('link-preview', { body: { url } });
      // image_url comes from a cache table / third-party page: only an https URL may reach <img src>
      return error || !isPreview(data) ? null : { ...data, image_url: safeHttpsUrl(data.image_url) };
    } catch {
      return null;
    }
  }).then(result => {
    cache.set(url, result);
    inflight.delete(url);
    return result;
  });
  inflight.set(url, request);
  return request;
}

/** Preview of a URL: `undefined` while loading, `null` when there is nothing to show. */
export function useLinkPreview(url: string | null, enabled = true): { preview: LinkPreviewData | null | undefined; loading: boolean } {
  const [, force] = useState(0);
  const known = url && cache.has(url) ? cache.get(url) ?? null : undefined;

  useEffect(() => {
    if (!url || !enabled || cache.has(url)) return;
    let alive = true;
    void fetchLinkPreview(url).then(() => { if (alive) force(n => n + 1); });
    return () => { alive = false; };
  }, [url, enabled]);

  return { preview: known, loading: !!url && enabled && known === undefined };
}

/** Test helper. */
export function _resetLinkPreviewCache() {
  cache.clear();
  inflight.clear();
}
