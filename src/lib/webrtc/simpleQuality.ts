import type { TierLimits } from '@/lib/entitlements';
import {
  clampPreset, presetAllowed, presetsFor, type ContentHint, type QualityPreset, type VideoSource,
} from './videoQuality';

/* Plain-language quality choices shown in the settings UI. Each choice maps onto an EXISTING preset id
   (and, for screen share, a content hint), so tier clamping and enforcement are reused unchanged. */

export type CameraChoiceId = 'low' | 'standard' | 'hd';
export type ScreenChoiceId = 'smooth' | 'sharp' | 'save';
export type ChoiceId = CameraChoiceId | ScreenChoiceId | 'ultra';

export interface QualityChoice<Id extends string = string> {
  id: Id;
  label: string;
  presetId: string;
  hint?: ContentHint;
}

export const CAMERA_CHOICES: readonly QualityChoice<CameraChoiceId>[] = [
  { id: 'low', label: 'Low data', presetId: '360p30' },
  { id: 'standard', label: 'Standard', presetId: '480p30' },
  { id: 'hd', label: 'HD 720p', presetId: '720p30' },
];

export const SCREEN_CHOICES: readonly QualityChoice<ScreenChoiceId>[] = [
  { id: 'smooth', label: 'Smooth', presetId: '720p30', hint: 'motion' },
  { id: 'sharp', label: 'Sharp text', presetId: '720p30', hint: 'detail' },
  { id: 'save', label: 'Save data', presetId: '480p15', hint: 'motion' },
];

export const CAMERA_HELP: Record<CameraChoiceId | 'ultra', string> = {
  low: 'Uses the least data. Good on a slow connection.',
  standard: 'A balance between quality and data.',
  hd: 'HD 720p looks best. Pick Low data on a slow connection.',
  ultra: 'Higher quality is coming with Nexus Plus.',
};

export const SCREEN_HELP: Record<ScreenChoiceId | 'ultra', string> = {
  smooth: 'Best for videos and games. Keeps motion fluid.',
  sharp: 'Best for text and slides. Keeps words easy to read.',
  save: 'Uses the least data. Good on a slow connection.',
  ultra: 'Higher quality is coming with Nexus Plus.',
};

/** Best preset the tier allows above 720p, or null when the tier has no such preset (free). */
export function ultraPreset(source: VideoSource, limits: TierLimits): QualityPreset | null {
  const list = presetsFor(source).filter(p => p.height > 720 && presetAllowed(p, limits));
  return list.length ? list[list.length - 1] : null;
}

export function selectedCameraChoice(savedId: unknown, limits: TierLimits): CameraChoiceId | 'ultra' {
  const p = clampPreset('camera', savedId, limits);
  if (p.height > 720) return 'ultra';
  return CAMERA_CHOICES.find(c => c.presetId === p.id)?.id ?? 'hd';
}

export function selectedScreenChoice(savedId: unknown, hint: ContentHint, limits: TierLimits): ScreenChoiceId | 'ultra' {
  const p = clampPreset('screen', savedId, limits);
  if (p.height > 720) return 'ultra';
  if (p.height <= 480) return 'save';
  return hint === 'detail' ? 'sharp' : 'smooth';
}


export function strugglingMessage(limitation: string | undefined): string | null {
  if (limitation === 'bandwidth') return 'Your connection is struggling. Try a lower quality for smoother video.';
  if (limitation === 'cpu') return 'Your computer is working hard. Try a lower quality for smoother video.';
  return null;
}
