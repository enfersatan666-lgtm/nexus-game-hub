/** Masks an email address for display: "hugo.martin@gmail.com" -> "h••••••@gmail.com". */
export function maskEmail(email: string | null | undefined): string {
  if (!email) return '';
  const at = email.lastIndexOf('@');
  if (at <= 0) return '•'.repeat(Math.min(Math.max(email.length, 3), 10));
  const local = email.slice(0, at);
  const domain = email.slice(at);
  const dots = Math.min(Math.max(local.length - 1, 3), 8);
  return `${local[0]}${'•'.repeat(dots)}${domain}`;
}
