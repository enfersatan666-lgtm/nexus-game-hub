import { describe, it, expect } from 'vitest';
import { canManage, canChangeRole, roleRank, compareRoles, isRole, type Role } from './permissions';

const roles: Role[] = ['owner', 'admin', 'moderator', 'member'];

describe('roleRank / compareRoles', () => {
  it('ordonne owner > admin > moderator > member', () => {
    expect(roles.map(roleRank)).toEqual([4, 3, 2, 1]);
    expect(compareRoles('admin', 'member')).toBeGreaterThan(0);
    expect(compareRoles('member', 'admin')).toBeLessThan(0);
    expect(compareRoles('mod', 'member')).toBeLessThan(0);
  });
  it('role inconnu ou absent = 0', () => {
    expect(roleRank(undefined)).toBe(0);
    expect(roleRank(null)).toBe(0);
    expect(roleRank('god')).toBe(0);
    expect(roleRank('toString')).toBe(0);
    expect(isRole('constructor')).toBe(false);
  });
});

describe('canManage', () => {
  const expected: Record<Role, Role[]> = {
    owner: ['admin', 'moderator', 'member'],
    admin: ['moderator', 'member'],
    moderator: ['member'],
    member: [],
  };
  for (const actor of roles) {
    for (const target of roles) {
      it(`${actor} -> ${target} : ${expected[actor].includes(target)}`, () => {
        expect(canManage(actor, target)).toBe(expected[actor].includes(target));
      });
    }
  }
  it('refuse les roles invalides', () => {
    expect(canManage(undefined, 'member')).toBe(false);
    expect(canManage('owner', null)).toBe(false);
    expect(canManage('owner', 'bogus')).toBe(false);
  });
});

describe('canChangeRole', () => {
  it('owner gere admins, moderateurs et membres', () => {
    expect(canChangeRole('owner', 'member', 'admin')).toBe(true);
    expect(canChangeRole('owner', 'admin', 'member')).toBe(true);
    expect(canChangeRole('owner', 'moderator', 'admin')).toBe(true);
  });
  it('admin ne touche pas au role admin', () => {
    expect(canChangeRole('admin', 'member', 'admin')).toBe(false);
    expect(canChangeRole('admin', 'admin', 'member')).toBe(false);
    expect(canChangeRole('admin', 'member', 'moderator')).toBe(true);
    expect(canChangeRole('admin', 'moderator', 'member')).toBe(true);
  });
  it('moderateur et membre ne changent aucun role', () => {
    expect(canChangeRole('moderator', 'member', 'moderator')).toBe(false);
    expect(canChangeRole('member', 'member', 'moderator')).toBe(false);
  });
  it('owner intouchable et jamais attribuable', () => {
    expect(canChangeRole('owner', 'owner', 'admin')).toBe(false);
    expect(canChangeRole('owner', 'admin', 'owner')).toBe(false);
    expect(canChangeRole('admin', 'member', 'owner')).toBe(false);
  });
  it('refuse un changement vers le meme role ou invalide', () => {
    expect(canChangeRole('owner', 'member', 'member')).toBe(false);
    expect(canChangeRole('owner', 'member', 'superadmin')).toBe(false);
  });
});
