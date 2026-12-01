/** Helpers shared by the authentication screens (error mapping, validation, strength). */

/** Maps raw Supabase auth messages to friendly English copy. */
export function friendlyAuthError(raw: string | undefined | null): string {
  const m = (raw ?? '').toLowerCase();
  if (!m) return 'Something went wrong. Please try again.';
  if (m.includes('invalid login credentials') || m.includes('invalid_credentials'))
    return 'Incorrect email or password. Double-check them and try again.';
  if (m.includes('email not confirmed'))
    return 'Your email is not confirmed yet. Check your inbox for the confirmation link.';
  if (m.includes('already registered') || m.includes('already been registered') || m.includes('user_already_exists') || m.includes('email_exists'))
    return 'An account with this email already exists. Try logging in instead.';
  if (m.includes('weak_password') || m.includes('password should') || m.includes('password is too') || m.includes('known to be weak') || m.includes('at least 6 characters'))
    return 'This password is too weak. Use at least 8 characters, mixing letters, numbers and symbols.';
  if (m.includes('should be different from the old password') || m.includes('same_password'))
    return 'Your new password must be different from the previous one.';
  if (m.includes('rate limit') || m.includes('rate_limit') || m.includes('too many requests') || m.includes('for security purposes'))
    return 'Too many attempts. Please wait a minute before trying again.';
  if (m.includes('email logins are disabled') || m.includes('email provider is disabled') || m.includes('email_provider_disabled'))
    return 'Email logins are disabled on this server. Contact the administrator.';
  if (m.includes('signups not allowed') || m.includes('signup is disabled') || m.includes('signups are disabled') || m.includes('email signups are disabled'))
    return 'New sign-ups are currently disabled.';
  if (m.includes('unable to validate email') || m.includes('invalid format') || m.includes('invalid email'))
    return 'That email address does not look valid.';
  if (m.includes('session missing') || m.includes('session_not_found') || m.includes('jwt expired') || m.includes('invalid or has expired') || m.includes('otp_expired'))
    return 'This link is invalid or has expired. Request a new one.';
  if (m.includes('failed to fetch') || m.includes('networkerror') || m.includes('network request failed') || m.includes('load failed'))
    return 'Network error. Check your connection and try again.';
  return 'Something went wrong. Please try again.';
}

export const USERNAME_MIN = 2;
export const USERNAME_MAX = 32;
export const PASSWORD_MIN = 8;

/** Returns an error message, or null when the username is valid. */
export function validateUsername(value: string): string | null {
  const v = value.trim();
  if (v.length < USERNAME_MIN) return `Username must be at least ${USERNAME_MIN} characters.`;
  if (v.length > USERNAME_MAX) return `Username must be at most ${USERNAME_MAX} characters.`;
  if (v.includes('#')) return 'Username cannot contain "#".';
  return null;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface PasswordStrength {
  /** 0 (empty) to 4 (strong) */
  score: 0 | 1 | 2 | 3 | 4;
  label: string;
}

export function passwordStrength(p: string): PasswordStrength {
  if (!p) return { score: 0, label: '' };
  let s = 0;
  if (p.length >= PASSWORD_MIN) s++;
  if (/[a-z]/.test(p) && /[A-Z]/.test(p)) s++;
  if (/[0-9]/.test(p)) s++;
  if (/[^A-Za-z0-9]/.test(p) || p.length >= 14) s++;
  const score = Math.max(1, s) as 1 | 2 | 3 | 4;
  const finalScore = p.length < PASSWORD_MIN ? 1 : score;
  return { score: finalScore as PasswordStrength['score'], label: ['', 'Weak', 'Fair', 'Good', 'Strong'][finalScore] };
}
