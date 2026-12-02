import { describe, it, expect } from 'vitest';
import {
  AUDIT_ACTION_CATEGORY, actionsOfCategory, auditCategoryOf, auditUserIds, formatAuditEntry, formatMinutes,
  type AuditRow, type AuditAction,
} from './auditLog';

const names: Record<string, string> = { a: 'Alice', b: 'Bob', c: 'Carl', d: 'Dana', e: 'Eve' };
const resolver = { user: (id: string) => names[id] ?? null, channel: (id: string) => (id === 'ch1' ? 'general' : null) };

const row = (action: string, over: Partial<AuditRow> = {}): AuditRow => ({
  id: 'x', server_id: 's', actor_id: 'a', action, target_type: null, target_id: null, details: {}, created_at: '2026-01-01T00:00:00Z', ...over,
});

describe('formatAuditEntry', () => {
  it('role actions', () => {
    expect(formatAuditEntry(row('role_create', { details: { name: 'Mods' } }), resolver)).toBe('Alice created role Mods');
    expect(formatAuditEntry(row('role_update', { details: { name: 'Mods' } }), resolver)).toBe('Alice updated role Mods');
    expect(formatAuditEntry(row('role_delete', { details: { name: 'Mods' } }), resolver)).toBe('Alice deleted role Mods');
    expect(formatAuditEntry(row('role_assign', { target_id: 'b', details: { role_name: 'Mods' } }), resolver)).toBe('Alice gave role Mods to Bob');
    expect(formatAuditEntry(row('role_unassign', { target_id: 'b', details: { name: 'Mods' } }), resolver)).toBe('Alice removed role Mods from Bob');
  });
  it('channel and category actions', () => {
    expect(formatAuditEntry(row('channel_create', { details: { name: 'news' } }), resolver)).toBe('Alice created channel #news');
    expect(formatAuditEntry(row('channel_delete', { details: { name: 'news' } }), resolver)).toBe('Alice deleted channel #news');
    expect(formatAuditEntry(row('category_create', { details: { name: 'Text' } }), resolver)).toBe('Alice created category Text');
    expect(formatAuditEntry(row('category_delete', { details: { name: 'Text' } }), resolver)).toBe('Alice deleted category Text');
  });
  it('member actions', () => {
    expect(formatAuditEntry(row('member_kick', { actor_id: 'b', target_id: 'c' }), resolver)).toBe('Bob kicked Carl');
    expect(formatAuditEntry(row('member_ban', { target_id: 'c', details: { reason: 'spam' } }), resolver)).toBe('Alice banned Carl (reason: spam)');
    expect(formatAuditEntry(row('member_ban', { target_id: 'c' }), resolver)).toBe('Alice banned Carl');
    expect(formatAuditEntry(row('member_unban', { target_id: 'c' }), resolver)).toBe('Alice unbanned Carl');
    expect(formatAuditEntry(row('member_timeout', { target_id: 'c', details: { minutes: 60 } }), resolver)).toBe('Alice timed out Carl for 1 hour');
    expect(formatAuditEntry(row('member_timeout_clear', { target_id: 'c' }), resolver)).toBe('Alice removed the timeout of Carl');
  });
  it('message delete with author and channel', () => {
    const r = row('message_delete', { actor_id: 'd', details: { author_id: 'e', channel_id: 'ch1' } });
    expect(formatAuditEntry(r, resolver)).toBe('Dana deleted a message from Eve in #general');
    expect(formatAuditEntry(row('message_delete', { actor_id: 'd', details: { channel_name: 'rules' } }), resolver)).toBe('Dana deleted a message in #rules');
  });
  it('invites and server', () => {
    expect(formatAuditEntry(row('invite_create', { details: { code: 'abc' } }), resolver)).toBe('Alice created an invite (abc)');
    expect(formatAuditEntry(row('invite_delete'), resolver)).toBe('Alice deleted an invite');
    expect(formatAuditEntry(row('server_update'), resolver)).toBe('Alice updated the server settings');
  });
  it('falls back gracefully', () => {
    expect(formatAuditEntry(row('member_kick', { actor_id: null, target_id: 'zzz' }), resolver)).toBe('Someone kicked Unknown user');
    expect(formatAuditEntry(row('weird_thing'), resolver)).toBe('Alice performed "weird_thing"');
    expect(formatAuditEntry(row('role_create', { details: null }), resolver)).toBe('Alice created role a role');
  });
});

describe('categories', () => {
  it('maps every contract action', () => {
    const all: AuditAction[] = ['role_create','role_update','role_delete','role_assign','role_unassign','channel_create','channel_delete','category_create','category_delete','member_kick','member_ban','member_unban','member_timeout','member_timeout_clear','message_delete','invite_create','invite_delete','server_update'];
    expect(Object.keys(AUDIT_ACTION_CATEGORY).sort()).toEqual([...all].sort());
    for (const a of all) expect(auditCategoryOf(a)).not.toBeNull();
    expect(auditCategoryOf('nope')).toBeNull();
  });
  it('lists actions of a category', () => {
    expect(actionsOfCategory('invites').sort()).toEqual(['invite_create', 'invite_delete']);
    expect(actionsOfCategory('members')).toHaveLength(5);
  });
});

describe('helpers', () => {
  it('formatMinutes', () => {
    expect(formatMinutes(5)).toBe('5 minutes');
    expect(formatMinutes(1)).toBe('1 minute');
    expect(formatMinutes(1440)).toBe('1 day');
    expect(formatMinutes(10080)).toBe('1 week');
    expect(formatMinutes(90)).toBe('90 minutes');
  });
  it('auditUserIds collects actor, target and author', () => {
    expect(auditUserIds(row('message_delete', { actor_id: 'd', details: { author_id: 'e' } })).sort()).toEqual(['d', 'e']);
    expect(auditUserIds(row('member_kick', { target_id: 'c' })).sort()).toEqual(['a', 'c']);
  });
});
