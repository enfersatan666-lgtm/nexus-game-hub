export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'offline';

export const statusDot: Record<PresenceStatus, string> = {
  online: 'bg-nexus-green',
  idle: 'bg-nexus-yellow',
  dnd: 'bg-nexus-red',
  offline: 'bg-muted-foreground/60',
};

export const statusLabel: Record<PresenceStatus, string> = {
  online: 'Online',
  idle: 'Idle',
  dnd: 'Do not disturb',
  offline: 'Offline',
};
