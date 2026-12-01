import { describe, expect, it } from 'vitest';
import { decideIncomingOffer, derivePeerStatus, isInitiator, isPolite, newSessionId } from './negotiation';

describe('initiator rule', () => {
  it('exactly one side of any pair is the initiator', () => {
    for (const [a, b] of [['a', 'b'], ['b', 'a'], ['0001', '0002'], ['x-9', 'x-10']]) {
      expect(isInitiator(a, b)).toBe(!isInitiator(b, a));
      expect(isPolite(a, b)).toBe(!isInitiator(a, b));
    }
    expect(isInitiator('a', 'b')).toBe(true);
  });
});

describe('decideIncomingOffer (glare)', () => {
  it('accepts when stable and idle', () => {
    expect(decideIncomingOffer({ polite: false, makingOffer: false, signalingState: 'stable' })).toBe('accept');
  });
  it('impolite peer ignores colliding offers', () => {
    expect(decideIncomingOffer({ polite: false, makingOffer: true, signalingState: 'stable' })).toBe('ignore');
    expect(decideIncomingOffer({ polite: false, makingOffer: false, signalingState: 'have-local-offer' })).toBe('ignore');
  });
  it('polite peer yields (accepts, implicit rollback)', () => {
    expect(decideIncomingOffer({ polite: true, makingOffer: true, signalingState: 'have-local-offer' })).toBe('accept');
  });
});

describe('derivePeerStatus', () => {
  it('maps native states', () => {
    expect(derivePeerStatus('new', 'new', false)).toBe('connecting');
    expect(derivePeerStatus('connecting', 'checking', false)).toBe('connecting');
    expect(derivePeerStatus('connected', 'connected', false)).toBe('connected');
    expect(derivePeerStatus('connecting', 'completed', false)).toBe('connected');
    expect(derivePeerStatus('disconnected', 'disconnected', true)).toBe('reconnecting');
    expect(derivePeerStatus('failed', 'failed', true)).toBe('failed');
    expect(derivePeerStatus('connecting', 'checking', true)).toBe('reconnecting');
    expect(derivePeerStatus('closed', 'closed', true)).toBe('failed');
  });
});

describe('newSessionId', () => {
  it('is deterministic with injected rand/now and distinct across calls', () => {
    expect(newSessionId(() => 0.5, () => 36)).toBe(newSessionId(() => 0.5, () => 36));
    expect(newSessionId(() => 0.1, () => 1)).not.toBe(newSessionId(() => 0.2, () => 1));
  });
});
