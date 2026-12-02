import { ROLE_RANK } from '@/hooks/useMembers';
import type { MemberRole } from '@/types/database';

/** RPC timeout_member takes MINUTES (0 clears, max 40320 = 28 days). */
export const TIMEOUT_OPTIONS: { label: string; minutes: number }[] = [
  { label: '5 minutes', minutes: 5 },
  { label: '10 minutes', minutes: 10 },
  { label: '1 hour', minutes: 60 },
  { label: '1 day', minutes: 1440 },
  { label: '1 week', minutes: 10080 },
];

export const MODERATION_REASON_MAX = 200;
export const REPORT_REASON_MAX = 300;

export const REPORT_PRESETS = ['Spam', 'Harassment', 'Hate', 'NSFW', 'Other'] as const;
export type ReportPreset = (typeof REPORT_PRESETS)[number];

/**
 * Whether the current user may ban / timeout a target. The SQL RPCs are the source of truth
 * (KICK_MEMBERS + strictly higher hierarchy, owner untouchable); this only drives the UI.
 * Hierarchy: legacy base role strictly higher, or both plain members and a strictly higher custom role.
 */
export function canModerateTarget(a: {
  canKickPerm: boolean;
  isSelf: boolean;
  myRole: MemberRole | null;
  targetRole: MemberRole;
  myTopPosition: number;
  targetTopPosition: number;
}): boolean {
  if (!a.canKickPerm || a.isSelf || !a.myRole || a.targetRole === 'owner') return false;
  if (a.myRole === 'owner') return true;
  if (ROLE_RANK[a.myRole] > ROLE_RANK[a.targetRole]) return true;
  return ROLE_RANK[a.myRole] === ROLE_RANK[a.targetRole] && a.myTopPosition > a.targetTopPosition;
}

/** A timeout is active while `until` is in the future. */
export const isTimeoutActive = (until: string | null | undefined, now: number = Date.now()): boolean => {
  if (!until) return false;
  const t = new Date(until).getTime();
  return Number.isFinite(t) && t > now;
};

/** Short remaining-time label ("5m", "2h", "3d") for a timeout end. */
export function timeoutRemainingLabel(until: string, now: number = Date.now()): string {
  const ms = new Date(until).getTime() - now;
  if (!(ms > 0)) return 'expired';
  const min = Math.ceil(ms / 60000);
  if (min < 60) return `${min}m`;
  const h = Math.ceil(min / 60);
  if (h < 48) return `${h}h`;
  return `${Math.ceil(h / 24)}d`;
}

/** Combines a preset and free text into the stored reason (1..300 chars) or null if invalid. */
export function buildReportReason(preset: ReportPreset | null, text: string): string | null {
  const t = text.trim();
  if (!preset) return null;
  if (preset === 'Other' && t.length === 0) return null;
  const out = t ? (preset === 'Other' ? t : `${preset}: ${t}`) : preset;
  if (out.length < 1 || out.length > REPORT_REASON_MAX) return null;
  return out;
}

/** First `max` characters of a message for the reports list. */
export function excerpt(content: string, max = 200): string {
  const c = content.replace(/\s+/g, ' ').trim();
  return c.length > max ? `${c.slice(0, max - 1)}…` : c;
}
