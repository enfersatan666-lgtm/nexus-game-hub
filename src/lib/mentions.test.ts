import { describe, it, expect } from 'vitest';
import {
  applyMentionCompletion, extractMentions, filterMentionCandidates, findMentionQuery, hasEveryone,
  messageMentionsUser, mentionsToPlain, prunePicks, roleToken, serializeMentions, tokenizeMentions,
  tokensToDisplay, userToken, type MentionCandidate, type MentionResolver,
} from './mentions';

const U1 = '11111111-1111-4111-8111-111111111111';
const U2 = '22222222-2222-4222-8222-222222222222';
const R1 = '33333333-3333-4333-8333-333333333333';

const resolver: MentionResolver = {
  user: id => (id === U1 ? { name: 'Alice' } : id === U2 ? { name: 'Bob' } : undefined),
  role: id => (id === R1 ? { name: 'Game Masters', color: '#ff0000' } : undefined),
};

describe('tokenizeMentions / extractMentions', () => {
  it('splits user, role and everyone tokens', () => {
    const segs = tokenizeMentions(`hi <@${U1}> and <@&${R1}> @everyone!`);
    expect(segs.map(s => s.type)).toEqual(['text', 'user', 'text', 'role', 'text', 'everyone', 'text']);
  });
  it('dedupes ids and lowercases them', () => {
    const set = extractMentions(`<@${U1.toUpperCase()}> <@${U1}> <@&${R1}>`);
    expect(set).toEqual({ userIds: [U1], roleIds: [R1], everyone: false });
  });
  it('does not treat foo@everyone as a mention', () => {
    expect(hasEveryone('mail me@everyone.com')).toBe(false);
    expect(hasEveryone('hey @everyone')).toBe(true);
    expect(extractMentions('x@everyonee').everyone).toBe(false);
  });
  it('ignores malformed tokens', () => {
    expect(tokenizeMentions('<@not-a-uuid>')).toEqual([{ type: 'text', value: '<@not-a-uuid>' }]);
  });
});

describe('messageMentionsUser', () => {
  it('matches direct, role, everyone and token fallback', () => {
    expect(messageMentionsUser({ content: 'x', mentioned_user_ids: [U1] }, U1)).toBe(true);
    expect(messageMentionsUser({ content: 'x', mentioned_role_ids: [R1] }, U1, [R1])).toBe(true);
    expect(messageMentionsUser({ content: 'x', mentioned_role_ids: [R1] }, U1, [])).toBe(false);
    expect(messageMentionsUser({ content: 'x', mention_everyone: true }, U1)).toBe(true);
    expect(messageMentionsUser({ content: `yo <@${U1}>` }, U1)).toBe(true);
    expect(messageMentionsUser({ content: `yo <@${U2}>` }, U1)).toBe(false);
  });
});

describe('findMentionQuery / applyMentionCompletion', () => {
  it('finds @query before the caret', () => {
    expect(findMentionQuery('hello @al', 9)).toEqual({ start: 6, query: 'al' });
    expect(findMentionQuery('@', 1)).toEqual({ start: 0, query: '' });
  });
  it('requires start or whitespace before @ (emails are not mentions)', () => {
    expect(findMentionQuery('me@example', 10)).toBeNull();
  });
  it('is null once whitespace follows the query', () => {
    expect(findMentionQuery('@al ', 4)).toBeNull();
  });
  it('replaces the query and adds a trailing space', () => {
    expect(applyMentionCompletion('hi @al', 3, 6, '@Alice')).toEqual({ text: 'hi @Alice ', caret: 10 });
    expect(applyMentionCompletion('hi @al there', 3, 6, '@Alice')).toEqual({ text: 'hi @Alice  there'.replace('  ', ' '), caret: 10 });
  });
});

describe('filterMentionCandidates', () => {
  const c = (kind: MentionCandidate['kind'], name: string): MentionCandidate => ({ key: `${kind}:${name}`, kind, name, token: name });
  const all = [c('role', 'Alpha'), c('user', 'Malik'), c('user', 'Alice'), c('everyone', 'everyone')];
  it('ranks prefix before substring and users before roles', () => {
    expect(filterMentionCandidates(all, 'al').map(x => x.name)).toEqual(['Alice', 'Alpha', 'Malik']);
  });
  it('returns everything for an empty query, respecting the limit', () => {
    expect(filterMentionCandidates(all, '', 2)).toHaveLength(2);
  });
});

describe('serializeMentions', () => {
  it('replaces picked labels with tokens, longest first', () => {
    const picks = [{ label: 'Alice', token: userToken(U1) }, { label: 'Alice B', token: userToken(U2) }];
    expect(serializeMentions('@Alice B and @Alice', picks)).toBe(`<@${U2}> and <@${U1}>`);
  });
  it('does not replace a partial word or unpicked text', () => {
    const picks = [{ label: 'Al', token: userToken(U1) }];
    expect(serializeMentions('@Alice @Al!', picks)).toBe(`@Alice <@${U1}>!`);
  });
  it('supports role names with spaces and regex characters', () => {
    expect(serializeMentions('@Game Masters (x)', [{ label: 'Game Masters', token: roleToken(R1) }])).toBe(`<@&${R1}> (x)`);
    expect(serializeMentions('@a.b ok', [{ label: 'a.b', token: userToken(U1) }])).toBe(`<@${U1}> ok`);
  });
  it('prunes picks that left the text', () => {
    expect(prunePicks('hello', [{ label: 'Alice', token: 't' }])).toEqual([]);
  });
});

describe('tokensToDisplay / mentionsToPlain', () => {
  it('round-trips through serializeMentions', () => {
    const content = `hey <@${U1}> and <@&${R1}>`;
    const { text, picks } = tokensToDisplay(content, resolver);
    expect(text).toBe('hey @Alice and @Game Masters');
    expect(serializeMentions(text, picks)).toBe(content);
  });
  it('uses @unknown for unresolvable ids', () => {
    expect(mentionsToPlain(`<@${'4'.repeat(8)}-4444-4444-8444-444444444444>`, resolver)).toBe('@unknown');
  });
});
