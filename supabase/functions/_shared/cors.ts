import { normalizeSiteUrl, resolveCorsOrigin } from './billingCore.ts';

export function corsHeaders(req: Request): Record<string, string> {
  const origin = resolveCorsOrigin(req.headers.get('Origin'), normalizeSiteUrl(Deno.env.get('SITE_URL')));
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (origin) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

/** Answer CORS preflight; returns null for other methods. */
export function handlePreflight(req: Request): Response | null {
  return req.method === 'OPTIONS' ? new Response(null, { status: 204, headers: corsHeaders(req) }) : null;
}
