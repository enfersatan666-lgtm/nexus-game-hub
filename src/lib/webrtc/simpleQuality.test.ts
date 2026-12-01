import { describe, expect, it } from 'vitest';
import { getLimits } from '@/lib/entitlements';
import {
  CAMERA_CHOICES, SCREEN_CHOICES, selectedCameraChoice, selectedScreenChoice, strugglingMessage, ultraPreset,
} from './simpleQuality';
import { CAMERA_PRESETS, SCREEN_PRESETS } from './videoQuality';

const free = getLimits('free');
const plus = getLimits('plus');

describe('simple quality choices', () => {
  it('map to existing presets the free tier allows', () => {
    for (const c of CAMERA_CHOICES) expect(CAMERA_PRESETS.some(p => p.id === c.presetId)).toBe(true);
    for (const c of SCREEN_CHOICES) expect(SCREEN_PRESETS.some(p => p.id === c.presetId)).toBe(true);
  });

  it('selects the camera choice from the saved preset', () => {
    expect(selectedCameraChoice('360p30', free)).toBe('low');
    expect(selectedCameraChoice('480p30', free)).toBe('standard');
    expect(selectedCameraChoice('720p30', free)).toBe('hd');
    expect(selectedCameraChoice('1080p60', free)).toBe('hd'); // clamped to the free maximum
    expect(selectedCameraChoice('1080p30', plus)).toBe('ultra');
    expect(selectedCameraChoice('garbage', free)).toBe('hd');
  });

  it('selects the screen choice from preset and hint', () => {
    expect(selectedScreenChoice('720p30', 'motion', free)).toBe('smooth');
    expect(selectedScreenChoice('720p30', 'detail', free)).toBe('sharp');
    expect(selectedScreenChoice('480p15', 'detail', free)).toBe('save');
    expect(selectedScreenChoice('1440p60', 'motion', free)).toBe('smooth');
    expect(selectedScreenChoice('1080p60', 'motion', plus)).toBe('ultra');
  });

  it('only offers Ultra to tiers above 720p', () => {
    expect(ultraPreset('camera', free)).toBeNull();
    expect(ultraPreset('screen', free)).toBeNull();
    expect(ultraPreset('camera', plus)?.height).toBe(1080);
  });

  it('only reports a friendly message when something is limiting', () => {
    expect(strugglingMessage('none')).toBeNull();
    expect(strugglingMessage('other')).toBeNull();
    expect(strugglingMessage('bandwidth')).toMatch(/connection/);
    expect(strugglingMessage('cpu')).toMatch(/computer/);
  });
});
