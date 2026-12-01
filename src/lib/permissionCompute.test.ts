import { describe, it, expect } from 'vitest';
import { ALL_PERMS, DEFAULT_EVERYONE_PERMS, PERM } from './permissionBits';
import {
  isPrivateChannel, buildMemberColorMap, computeChannelPerms, computeServerPerms, highestHoistedRole, isHexColor,
  reorderRoles, setTriState, sortRoles, toBits, topRolePosition, triStateOf,
  type OverwriteRow, type RoleRow,
} from './permissionCompute';

const role = (id: string, over: Partial<RoleRow> = {}): RoleRow => ({
  id, server_id: 's', name: id, color: null, position: 1, permissions: 0, hoist: false, is_default: false, ...over,
});
const everyone = role('ev', { is_default: true, position: 0, permissions: DEFAULT_EVERYONE_PERMS });
const mod = role('mod', { position: 5, permissions: PERM.MANAGE_MESSAGES, color: '#ff0000', hoist: true });
const vip = role('vip', { position: 2, permissions: PERM.MANAGE_EMOJIS, color: '#00ff00' });
const roles = [everyone, mod, vip];

describe('computeServerPerms', () => {
  it('owner and admin get every bit', () => {
    expect(computeServerPerms({ legacyRole: 'owner', roles, assignedRoleIds: [] })).toBe(ALL_PERMS);
    expect(computeServerPerms({ legacyRole: 'admin', roles, assignedRoleIds: [] })).toBe(ALL_PERMS);
  });
  it('plain member gets @everyone only', () => {
    expect(computeServerPerms({ legacyRole: 'member', roles, assignedRoleIds: [] })).toBe(DEFAULT_EVERYONE_PERMS);
  });
  it('legacy moderator adds moderation bits', () => {
    const p = computeServerPerms({ legacyRole: 'moderator', roles, assignedRoleIds: [] });
    expect(p & PERM.KICK_MEMBERS).toBeTruthy();
    expect(p & PERM.MANAGE_MESSAGES).toBeTruthy();
    expect(p & PERM.MANAGE_ROLES).toBe(0);
  });
  it('ORs assigned roles', () => {
    const p = computeServerPerms({ legacyRole: 'member', roles, assignedRoleIds: ['mod', 'vip'] });
    expect(p).toBe(DEFAULT_EVERYONE_PERMS | PERM.MANAGE_MESSAGES | PERM.MANAGE_EMOJIS);
  });
  it('a role with ADMINISTRATOR grants all', () => {
    const adm = role('adm', { permissions: PERM.ADMINISTRATOR });
    expect(computeServerPerms({ legacyRole: 'member', roles: [everyone, adm], assignedRoleIds: ['adm'] })).toBe(ALL_PERMS);
  });
  it('accepts string bigints', () => {
    expect(toBits('5')).toBe(5);
    expect(toBits(null)).toBe(0);
  });
});

describe('computeChannelPerms', () => {
  const ow = (o: Partial<OverwriteRow>): OverwriteRow => ({
    id: Math.random().toString(), channel_id: 'c', target_type: 'role', target_id: 'ev', allow: 0, deny: 0, ...o,
  });
  const base = DEFAULT_EVERYONE_PERMS;
  const run = (overwrites: OverwriteRow[], assigned: string[] = [], channelId = 'c') =>
    computeChannelPerms({ base, userId: 'u', channelId, roles, assignedRoleIds: assigned, overwrites });

  it('no overwrites = base', () => expect(run([])).toBe(base));
  it('@everyone deny hides the channel', () => {
    expect(run([ow({ deny: PERM.VIEW_CHANNELS })]) & PERM.VIEW_CHANNELS).toBe(0);
  });
  it('role allow re-enables over @everyone deny', () => {
    const p = run([ow({ deny: PERM.VIEW_CHANNELS }), ow({ target_id: 'vip', allow: PERM.VIEW_CHANNELS })], ['vip']);
    expect(p & PERM.VIEW_CHANNELS).toBeTruthy();
  });
  it('role overwrite ignored when the role is not assigned', () => {
    const p = run([ow({ deny: PERM.VIEW_CHANNELS }), ow({ target_id: 'vip', allow: PERM.VIEW_CHANNELS })], []);
    expect(p & PERM.VIEW_CHANNELS).toBe(0);
  });
  it('member overwrite wins over roles', () => {
    const p = run([
      ow({ target_id: 'vip', allow: PERM.SEND_MESSAGES }),
      ow({ target_type: 'member', target_id: 'u', deny: PERM.SEND_MESSAGES }),
    ], ['vip']);
    expect(p & PERM.SEND_MESSAGES).toBe(0);
  });
  it('ignores overwrites of other channels and other members', () => {
    const p = run([
      ow({ channel_id: 'other', deny: PERM.VIEW_CHANNELS }),
      ow({ target_type: 'member', target_id: 'x', deny: PERM.VIEW_CHANNELS }),
    ]);
    expect(p).toBe(base);
  });
  it('administrator ignores overwrites', () => {
    const p = computeChannelPerms({
      base: ALL_PERMS, userId: 'u', channelId: 'c', roles, assignedRoleIds: [], overwrites: [ow({ deny: PERM.VIEW_CHANNELS })],
    });
    expect(p).toBe(ALL_PERMS);
  });
});

describe('role helpers', () => {
  it('sortRoles: highest first, @everyone last', () => {
    expect(sortRoles(roles).map(r => r.id)).toEqual(['mod', 'vip', 'ev']);
  });
  it('topRolePosition', () => {
    expect(topRolePosition(roles, ['vip', 'mod'])).toBe(5);
    expect(topRolePosition(roles, [])).toBe(-1);
  });
  it('buildMemberColorMap picks the highest coloured role', () => {
    const map = buildMemberColorMap(
      [...roles, role('nocolor', { position: 9 }), role('bad', { position: 10, color: 'red' })],
      [
        { server_id: 's', user_id: 'u1', role_id: 'vip' },
        { server_id: 's', user_id: 'u1', role_id: 'mod' },
        { server_id: 's', user_id: 'u1', role_id: 'nocolor' },
        { server_id: 's', user_id: 'u2', role_id: 'vip' },
        { server_id: 's', user_id: 'u3', role_id: 'bad' },
      ],
    );
    expect(map.get('u1')).toBe('#ff0000');
    expect(map.get('u2')).toBe('#00ff00');
    expect(map.has('u3')).toBe(false);
  });
  it('highestHoistedRole', () => {
    expect(highestHoistedRole(roles, ['vip', 'mod'])?.id).toBe('mod');
    expect(highestHoistedRole(roles, ['vip'])).toBeNull();
  });
  it('isHexColor', () => {
    expect(isHexColor('#a1B2c3')).toBe(true);
    expect(isHexColor('#abc')).toBe(false);
    expect(isHexColor(null)).toBe(false);
  });
});

describe('tri-state', () => {
  it('round-trips', () => {
    let o = setTriState(undefined, PERM.CONNECT, 'allow');
    expect(triStateOf(o, PERM.CONNECT)).toBe('allow');
    o = setTriState(o, PERM.CONNECT, 'deny');
    expect(triStateOf(o, PERM.CONNECT)).toBe('deny');
    expect(o.allow & PERM.CONNECT).toBe(0);
    o = setTriState(o, PERM.CONNECT, 'inherit');
    expect(o).toEqual({ allow: 0, deny: 0 });
  });
  it('keeps other bits', () => {
    const o = setTriState({ allow: PERM.SPEAK, deny: PERM.VIDEO }, PERM.CONNECT, 'allow');
    expect(triStateOf(o, PERM.SPEAK)).toBe('allow');
    expect(triStateOf(o, PERM.VIDEO)).toBe('deny');
  });
});

describe('reorderRoles', () => {
  const a = role('a', { position: 3 });
  const b = role('b', { position: 2 });
  const c = role('c', { position: 1 });
  it('swaps two neighbours', () => {
    expect(reorderRoles([a, b, c], 'b', -1)).toEqual(expect.arrayContaining([{ id: 'b', position: 3 }, { id: 'a', position: 2 }]));
  });
  it('does nothing at the edges', () => {
    expect(reorderRoles([a, b, c], 'a', -1)).toEqual([]);
    expect(reorderRoles([a, b, c], 'c', 1)).toEqual([]);
  });
  it('resolves ties so the move is effective', () => {
    const x = role('x', { position: 1, created_at: '1' });
    const y = role('y', { position: 1, created_at: '2' });
    const ups = reorderRoles([x, y], 'y', -1); // displayed order: x, y (ties by creation)
    const pos = new Map([[x.id, x.position], [y.id, y.position]]);
    ups.forEach(u => pos.set(u.id, u.position));
    expect(pos.get('x')).not.toBe(pos.get('y'));
  });
});

describe('isPrivateChannel', () => {
  const o = (deny: number): OverwriteRow => ({ id: '1', channel_id: 'c', target_type: 'role', target_id: 'ev', allow: 0, deny });
  it('detects an @everyone VIEW deny', () => {
    expect(isPrivateChannel([o(PERM.VIEW_CHANNELS)], 'ev', 'c')).toBe(true);
    expect(isPrivateChannel([o(PERM.SPEAK)], 'ev', 'c')).toBe(false);
    expect(isPrivateChannel([o(PERM.VIEW_CHANNELS)], 'ev', 'other')).toBe(false);
    expect(isPrivateChannel([], undefined, 'c')).toBe(false);
  });
});
