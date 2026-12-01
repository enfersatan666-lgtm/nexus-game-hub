/** Pure negotiation rules (initiator / glare handling). */

/** The lexicographically smaller userId creates the initial offer. */
export function isInitiator(selfId: string, peerId: string): boolean {
  return selfId < peerId;
}

/** Perfect negotiation: the non-initiator is "polite" and yields on glare. */
export function isPolite(selfId: string, peerId: string): boolean {
  return !isInitiator(selfId, peerId);
}

export interface OfferContext {
  polite: boolean;
  makingOffer: boolean;
  signalingState: string;
}

/** Decide what to do with an incoming offer (RFC 8829 perfect negotiation). */
export function decideIncomingOffer(ctx: OfferContext): 'accept' | 'ignore' {
  const collision = ctx.makingOffer || ctx.signalingState !== 'stable';
  return collision && !ctx.polite ? 'ignore' : 'accept';
}

export type PeerStatus = 'connecting' | 'connected' | 'reconnecting' | 'failed';

/** Map native states to the UI status. */
export function derivePeerStatus(connectionState: string, iceState: string, wasConnected: boolean): PeerStatus {
  if (connectionState === 'failed' || iceState === 'failed') return 'failed';
  if (connectionState === 'connected' || iceState === 'connected' || iceState === 'completed') return 'connected';
  if (connectionState === 'disconnected' || iceState === 'disconnected') return 'reconnecting';
  if (connectionState === 'closed') return 'failed';
  return wasConnected ? 'reconnecting' : 'connecting';
}

export const PEER_STATUS_LABEL: Record<PeerStatus, string> = {
  connecting: 'Connecting...',
  connected: 'Connected',
  reconnecting: 'Reconnecting...',
  failed: 'Connection failed',
};

export function newSessionId(rand: () => number = Math.random, now: () => number = Date.now): string {
  return `${now().toString(36)}-${Math.floor(rand() * 1e9).toString(36)}`;
}
