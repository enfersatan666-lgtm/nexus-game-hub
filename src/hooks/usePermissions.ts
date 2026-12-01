// STUB — replaced by the Roles/Permissions agent. Keeps the contract signature from docs/schema-0003.md.
import { ALL_PERMS } from '@/lib/permissionBits';

export interface PermissionState {
  perms: number;
  can: (bit: number) => boolean;
  loading: boolean;
}

const allowAll: PermissionState = { perms: ALL_PERMS, can: () => true, loading: false };

export function useServerPermissions(_serverId: string | null): PermissionState {
  return allowAll;
}

export function useChannelPermissions(_serverId: string | null, _channelId: string | null): PermissionState {
  return allowAll;
}
