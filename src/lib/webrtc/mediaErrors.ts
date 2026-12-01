export type MediaFailure = 'denied' | 'not-found' | 'in-use' | 'overconstrained' | 'cancelled' | 'error';

/** Classify a getUserMedia / getDisplayMedia rejection. */
export function classifyMediaError(err: unknown): MediaFailure {
  const name = (err as { name?: string } | null)?.name ?? '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return 'denied';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'not-found';
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'in-use';
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return 'overconstrained';
    default:
      return 'error';
  }
}

export const MIC_MESSAGES: Record<Exclude<MediaFailure, 'overconstrained' | 'cancelled'>, string> = {
  denied: 'Microphone access was denied. Allow it in your system settings.',
  'not-found': 'No microphone found. Plug one in and try again.',
  'in-use': 'The microphone is busy or unavailable. Close other apps using it and try again.',
  error: 'Could not start the microphone.',
};

export const CAMERA_MESSAGES: Record<Exclude<MediaFailure, 'overconstrained' | 'cancelled'>, string> = {
  denied: 'Camera access was denied. Allow it in your system settings.',
  'not-found': 'No camera found.',
  'in-use': 'The camera is busy or unavailable.',
  error: 'Could not start the camera.',
};

export const SCREEN_ERROR = 'Could not start screen sharing.';
