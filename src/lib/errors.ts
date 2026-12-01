/** Extrait un message lisible d'une valeur inconnue (catch (err: unknown)). */
export function errorMessage(err: unknown, fallback = 'Unknown error'): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const m = (err as { message?: unknown }).message;
    if (typeof m === 'string') return m;
  }
  if (typeof err === 'string') return err;
  return fallback;
}

/**
 * Message d'erreur lisible (anglais) pour l'utilisateur final : traduit les erreurs
 * Postgres / Storage / reseau les plus courantes, sinon retombe sur errorMessage().
 */
export function friendlyError(err: unknown, fallback = 'Something went wrong. Please try again.'): string {
  const raw = errorMessage(err, '');
  const code = typeof err === 'object' && err !== null && 'code' in err
    ? String((err as { code?: unknown }).code ?? '')
    : '';
  const lower = raw.toLowerCase();

  if (code === '23505' || lower.includes('duplicate key')) {
    return 'That username and tag combination is already taken. Try a different username.';
  }
  if (code === '23514' || lower.includes('violates check constraint')) {
    return 'One of the values is too long or not allowed.';
  }
  if (lower.includes('bucket not found')) {
    return 'The "avatars" storage bucket does not exist yet. Ask an admin to run the latest database migration (0002_fix_avatars.sql).';
  }
  if (lower.includes('row-level security') || lower.includes('row level security') || code === '42501') {
    return 'Permission denied. You are not allowed to do this, or the storage policies are missing (run migration 0002_fix_avatars.sql).';
  }
  if (lower.includes('mime type') || lower.includes('not supported')) {
    return 'This file type is not supported. Use PNG, JPEG, WebP or GIF.';
  }
  if (lower.includes('exceeded the maximum allowed size') || lower.includes('payload too large') || lower.includes('too large')) {
    return 'This file is too large. The maximum size is 5 MB.';
  }
  if (isNetworkError(err)) {
    return 'Network error. Check your connection and try again.';
  }
  if (code === 'PGRST301' || code === 'PGRST303' || lower.includes('jwt expired') || lower.includes('invalid jwt')) {
    return 'Your session has expired. Please sign in again.';
  }
  if (code === 'PGRST116' || lower.includes('json object requested, multiple (or no) rows returned')) {
    return 'We could not find what you were looking for. It may have been deleted.';
  }
  if (code === '23503' || lower.includes('violates foreign key constraint')) {
    return 'This item refers to something that no longer exists.';
  }
  if (code === '23502' || lower.includes('violates not-null constraint')) {
    return 'A required value is missing.';
  }
  if (code === '57014' || lower.includes('statement timeout') || lower.includes('timed out') || lower.includes('timeout')) {
    return 'The server took too long to answer. Please try again.';
  }
  if (code === '429' || lower.includes('too many requests') || lower.includes('rate limit')) {
    return 'Too many requests. Please wait a moment and try again.';
  }
  const status = httpStatus(err);
  if (status !== null && status >= 500) {
    return 'The server is having trouble right now. Please try again in a moment.';
  }
  if (status === 401) return 'Your session has expired. Please sign in again.';
  if (status === 403) return 'Permission denied. You are not allowed to do this.';
  if (status === 404) return 'We could not find what you were looking for.';
  if (status === 429) return 'Too many requests. Please wait a moment and try again.';
  return raw || fallback;
}

function httpStatus(err: unknown): number | null {
  if (typeof err !== 'object' || err === null) return null;
  const e = err as { status?: unknown; statusCode?: unknown };
  const n = Number(e.status ?? e.statusCode);
  return Number.isInteger(n) && n >= 100 && n <= 599 ? n : null;
}

/** True when the failure comes from the network itself (offline, DNS, CORS-less abort...), not from the server. */
export function isNetworkError(err: unknown): boolean {
  const lower = errorMessage(err, '').toLowerCase();
  return (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('fetch failed') ||
    lower.includes('network error') ||
    lower.includes('err_internet_disconnected')
  );
}

// ---------------------------------------------------------------- IMAGES

export const IMAGE_MAX_BYTES = 5 * 1024 * 1024; // = file_size_limit du bucket "avatars"
export const IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'] as const;
export const IMAGE_ACCEPT = IMAGE_MIME_TYPES.join(',');

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
};

/** Toutes les extensions possibles (pour nettoyer les anciens fichiers apres changement de format). */
export const IMAGE_EXTENSIONS = ['png', 'jpg', 'webp', 'gif'] as const;

/** Extension de stockage deduite du type MIME (jamais du nom de fichier). */
export function imageExtension(file: Pick<File, 'type'>): string {
  return MIME_TO_EXT[file.type] ?? 'png';
}

/** Retourne un message d'erreur anglais, ou null si le fichier est valide. */
export function validateImageFile(file: File): string | null {
  if (!(IMAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
    return 'Unsupported file type. Please choose a PNG, JPEG, WebP or GIF image.';
  }
  if (file.size === 0) return 'This file is empty.';
  if (file.size > IMAGE_MAX_BYTES) {
    const mb = (file.size / (1024 * 1024)).toFixed(1);
    return `This image is ${mb} MB. The maximum allowed size is 5 MB.`;
  }
  return null;
}

/** Ajoute ?v=<timestamp> pour contourner le cache navigateur/CDN (meme chemin reutilise). */
export function withCacheBust(url: string, version: number = Date.now()): string {
  const base = url.split('?')[0];
  return `${base}?v=${version}`;
}
