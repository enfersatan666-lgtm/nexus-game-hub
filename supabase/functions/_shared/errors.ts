import { corsHeaders } from './cors.ts';

export function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

/** Error response with a stable machine code and a message that is safe to show to users (never internal details). */
export function fail(req: Request, status: number, code: string, message: string): Response {
  return json(req, { error: code, message }, status);
}

/** Never log secrets: only a short, scrubbed message. */
export function logError(scope: string, err: unknown): void {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`[${scope}] ${msg.replace(/(sk|rk|whsec)_[A-Za-z0-9_]+/g, '$1_***').slice(0, 500)}`);
}
