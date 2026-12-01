/** Pure formatting for the server audit log (contract: docs/schema-0004.md, table audit_log). */

export type AuditAction =
  | 'role_create' | 'role_update' | 'role_delete' | 'role_assign' | 'role_unassign'
  | 'channel_create' | 'channel_delete' | 'category_create' | 'category_delete'
  | 'member_kick' | 'member_ban' | 'member_unban' | 'member_timeout' | 'member_timeout_clear'
  | 'message_delete' | 'invite_create' | 'invite_delete' | 'server_update';

export type AuditCategory = 'roles' | 'channels' | 'members' | 'messages' | 'invites' | 'server';

export interface AuditRow {
  id: string;
  server_id: string;
  actor_id: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  details: Record<string, unknown> | null;
  created_at: string;
}

export const AUDIT_CATEGORIES: { id: AuditCategory; label: string }[] = [
  { id: 'roles', label: 'Roles' },
  { id: 'channels', label: 'Channels' },
  { id: 'members', label: 'Members' },
  { id: 'messages', label: 'Messages' },
  { id: 'invites', label: 'Invites' },
  { id: 'server', label: 'Server' },
];

export const AUDIT_ACTION_CATEGORY: Record<AuditAction, AuditCategory> = {
  role_create: 'roles',
  role_update: 'roles',
  role_delete: 'roles',
  role_assign: 'roles',
  role_unassign: 'roles',
  channel_create: 'channels',
  channel_delete: 'channels',
  category_create: 'channels',
  category_delete: 'channels',
  member_kick: 'members',
  member_ban: 'members',
  member_unban: 'members',
  member_timeout: 'members',
  member_timeout_clear: 'members',
  message_delete: 'messages',
  invite_create: 'invites',
  invite_delete: 'invites',
  server_update: 'server',
};

export const auditCategoryOf = (action: string): AuditCategory | null =>
  (AUDIT_ACTION_CATEGORY as Record<string, AuditCategory>)[action] ?? null;

/** Actions belonging to a category (used for the server-side `in` filter). */
export const actionsOfCategory = (cat: AuditCategory): string[] =>
  Object.entries(AUDIT_ACTION_CATEGORY).filter(([, c]) => c === cat).map(([a]) => a);

export interface AuditResolver {
  /** Display name of a user id, or null when unknown. */
  user: (id: string) => string | null;
  /** Role name for a role id, or null. */
  role?: (id: string) => string | null;
  /** Channel name for a channel id, or null. */
  channel?: (id: string) => string | null;
}

const str = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

function firstStr(d: Record<string, unknown>, keys: string[]): string | null {
  for (const k of keys) { const v = str(d[k]); if (v) return v; }
  return null;
}

/** "5 minutes", "1 hour", "2 days"... for a duration in minutes. */
export function formatMinutes(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return '0 minutes';
  const units: [number, string][] = [[10080, 'week'], [1440, 'day'], [60, 'hour'], [1, 'minute']];
  for (const [size, name] of units) {
    if (minutes % size === 0) {
      const n = minutes / size;
      return `${n} ${name}${n === 1 ? '' : 's'}`;
    }
  }
  return `${minutes} minutes`;
}

const UNKNOWN_USER = 'Unknown user';
const SOMEONE = 'Someone';

/** One human sentence for an audit entry. Never throws, whatever `details` contains. */
export function formatAuditEntry(row: AuditRow, r: AuditResolver): string {
  const d = row.details ?? {};
  const actor = row.actor_id ? (r.user(row.actor_id) ?? firstStr(d, ['actor_name', 'actor']) ?? UNKNOWN_USER) : SOMEONE;
  const targetUser = row.target_id
    ? (r.user(row.target_id) ?? firstStr(d, ['target_name', 'username', 'user_name']) ?? UNKNOWN_USER)
    : (firstStr(d, ['target_name', 'username', 'user_name']) ?? UNKNOWN_USER);
  const name = firstStr(d, ['name']);
  const roleName = (() => {
    const fromDetails = firstStr(d, ['role_name', 'role']);
    if (fromDetails) return fromDetails;
    const rid = str(d.role_id);
    const resolved = rid && r.role ? r.role(rid) : null;
    if (resolved) return resolved;
    if (row.target_type === 'role' && row.target_id && r.role) return r.role(row.target_id) ?? name ?? 'a role';
    return name ?? 'a role';
  })();
  const q = (s: string) => s;

  switch (row.action) {
    case 'role_create': return `${actor} created role ${q(name ?? roleName)}`;
    case 'role_update': return `${actor} updated role ${q(name ?? roleName)}`;
    case 'role_delete': return `${actor} deleted role ${q(name ?? roleName)}`;
    case 'role_assign': return `${actor} gave role ${roleName} to ${targetUser}`;
    case 'role_unassign': return `${actor} removed role ${roleName} from ${targetUser}`;
    case 'channel_create': return `${actor} created channel #${name ?? 'unknown'}`;
    case 'channel_delete': return `${actor} deleted channel #${name ?? 'unknown'}`;
    case 'category_create': return `${actor} created category ${name ?? 'unknown'}`;
    case 'category_delete': return `${actor} deleted category ${name ?? 'unknown'}`;
    case 'member_kick': return `${actor} kicked ${targetUser}`;
    case 'member_ban': {
      const reason = str(d.reason);
      return `${actor} banned ${targetUser}${reason ? ` (reason: ${reason})` : ''}`;
    }
    case 'member_unban': return `${actor} unbanned ${targetUser}`;
    case 'member_timeout': {
      const mins = typeof d.minutes === 'number' ? d.minutes : Number(d.minutes);
      const reason = str(d.reason);
      const dur = Number.isFinite(mins) && mins > 0 ? ` for ${formatMinutes(mins)}` : '';
      return `${actor} timed out ${targetUser}${dur}${reason ? ` (reason: ${reason})` : ''}`;
    }
    case 'member_timeout_clear': return `${actor} removed the timeout of ${targetUser}`;
    case 'message_delete': {
      const authorId = firstStr(d, ['author_id', 'message_author_id', 'user_id']);
      const author = authorId ? (r.user(authorId) ?? firstStr(d, ['author_name', 'author'])) : firstStr(d, ['author_name', 'author']);
      const chId = firstStr(d, ['channel_id']);
      const ch = firstStr(d, ['channel_name', 'channel']) ?? (chId && r.channel ? r.channel(chId) : null);
      return `${actor} deleted a message${author ? ` from ${author}` : ''}${ch ? ` in #${ch}` : ''}`;
    }
    case 'invite_create': {
      const code = firstStr(d, ['code']);
      return `${actor} created an invite${code ? ` (${code})` : ''}`;
    }
    case 'invite_delete': {
      const code = firstStr(d, ['code']);
      return `${actor} deleted an invite${code ? ` (${code})` : ''}`;
    }
    case 'server_update': return `${actor} updated the server settings`;
    default: return `${actor} performed "${row.action}"`;
  }
}

/** All user ids an entry refers to (to resolve their names in one query). */
export function auditUserIds(row: AuditRow): string[] {
  const d = row.details ?? {};
  const ids = new Set<string>();
  if (row.actor_id) ids.add(row.actor_id);
  if (row.target_id && (row.target_type === 'user' || row.target_type === 'member' || row.target_type === 'profile'
    || row.action.startsWith('member_') || row.action === 'role_assign' || row.action === 'role_unassign')) {
    ids.add(row.target_id);
  }
  for (const k of ['author_id', 'message_author_id', 'user_id']) {
    const v = str(d[k]); if (v) ids.add(v);
  }
  return [...ids];
}
