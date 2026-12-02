import { describe, expect, it } from 'vitest';
import { verifyRingCaller } from './ringTrust';

const ME = '11111111-1111-4111-8111-111111111111';
const FRIEND = '22222222-2222-4222-8222-222222222222';
const STRANGER = '33333333-3333-4333-8333-333333333333';

interface World { profiles: Record<string, { id: string; username: string; avatar_url: string | null }>; friends: boolean; dm: boolean }

/** Tiny stand-in for the supabase query builder: every call resolves with what `world` says. */
function client(world: World) {
  return {
    from(table: string) {
      const state = { id: '' };
      const builder: Record<string, unknown> = {
        select: () => builder,
        eq: (col: string, v: string) => { if (col === 'id') state.id = v; return builder; },
        or: () => builder,
        maybeSingle: async () => ({ data: world.profiles[state.id] ?? null, error: null }),
        then: (resolve: (v: unknown) => void) => resolve({ count: (table === 'friends' ? world.friends : world.dm) ? 1 : 0, error: null }),
      };
      return builder;
    },
  } as never;
}

const ring = (id: string, kind: 'dm' | 'group' = 'dm') => ({ kind, from: { id, username: 'PAYLOAD NAME', avatarUrl: 'https://evil.example/a.png' } });

describe('verifyRingCaller', () => {
  const profiles = { [FRIEND]: { id: FRIEND, username: 'Real Friend', avatar_url: 'https://cdn.example/f.png' }, [STRANGER]: { id: STRANGER, username: 'Stranger', avatar_url: null } };

  it('shows the database identity, never the payload one', async () => {
    const r = await verifyRingCaller(client({ profiles, friends: true, dm: false }), ME, ring(FRIEND));
    expect(r).toEqual({ id: FRIEND, username: 'Real Friend', avatarUrl: 'https://cdn.example/f.png' });
  });
  it('accepts an existing DM thread when not friends', async () => {
    expect(await verifyRingCaller(client({ profiles, friends: false, dm: true }), ME, ring(STRANGER))).not.toBeNull();
  });
  it('drops a ring from someone with no relationship', async () => {
    expect(await verifyRingCaller(client({ profiles, friends: false, dm: false }), ME, ring(STRANGER))).toBeNull();
  });
  it('drops an unknown caller id and non-uuid ids', async () => {
    const c = client({ profiles, friends: true, dm: true });
    expect(await verifyRingCaller(c, ME, ring('44444444-4444-4444-8444-444444444444'))).toBeNull();
    expect(await verifyRingCaller(c, ME, ring('u1'))).toBeNull();
    expect(await verifyRingCaller(c, ME, ring(ME))).toBeNull();
  });
  it('group rings need the caller to belong to the group', async () => {
    const c = client({ profiles, friends: false, dm: false });
    expect(await verifyRingCaller(c, ME, ring(FRIEND, 'group'), [FRIEND, ME])).not.toBeNull();
    expect(await verifyRingCaller(c, ME, ring(FRIEND, 'group'), [ME])).toBeNull();
    expect(await verifyRingCaller(c, ME, ring(FRIEND, 'group'))).toBeNull();
  });
  it('fails closed when the backend throws', async () => {
    const boom = { from: () => { throw new Error('down'); } } as never;
    expect(await verifyRingCaller(boom, ME, ring(FRIEND))).toBeNull();
  });
});
