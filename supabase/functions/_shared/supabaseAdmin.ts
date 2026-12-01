import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

/** Service-role client. Server only: bypasses RLS. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected by Supabase. */
export function adminClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) throw new Error('Supabase environment is not configured');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/** Resolve the calling user from the Authorization header. Returns null if missing/invalid. */
export async function userFromRequest(req: Request, admin: SupabaseClient): Promise<{ id: string; email: string | null } | null> {
  const header = req.headers.get('Authorization') ?? '';
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) return null;
  const { data, error } = await admin.auth.getUser(match[1]);
  if (error || !data.user) return null;
  return { id: data.user.id, email: data.user.email ?? null };
}
