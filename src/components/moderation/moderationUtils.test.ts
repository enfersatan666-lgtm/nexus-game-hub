import { describe, it, expect } from 'vitest';
import {
  buildReportReason, canModerateTarget, excerpt, isTimeoutActive, timeoutRemainingLabel, TIMEOUT_OPTIONS,
} from './moderationUtils';

const base = { canKickPerm: true, isSelf: false, myRole: 'moderator' as const, targetRole: 'member' as const, myTopPosition: 0, targetTopPosition: 0 };

describe('canModerateTarget', () => {
  it('requires the permission and a different target', () => {
    expect(canModerateTarget(base)).toBe(true);
    expect(canModerateTarget({ ...base, canKickPerm: false })).toBe(false);
    expect(canModerateTarget({ ...base, isSelf: true })).toBe(false);
  });
  it('never targets the owner and respects hierarchy', () => {
    expect(canModerateTarget({ ...base, myRole: 'admin', targetRole: 'owner' })).toBe(false);
    expect(canModerateTarget({ ...base, targetRole: 'moderator' })).toBe(false);
    expect(canModerateTarget({ ...base, myRole: 'admin', targetRole: 'moderator' })).toBe(true);
    expect(canModerateTarget({ ...base, myRole: 'owner', targetRole: 'admin' })).toBe(true);
  });
  it('uses custom role positions between equal base roles', () => {
    expect(canModerateTarget({ ...base, myRole: 'member', myTopPosition: 5, targetTopPosition: 2 })).toBe(true);
    expect(canModerateTarget({ ...base, myRole: 'member', myTopPosition: 2, targetTopPosition: 2 })).toBe(false);
  });
});

describe('timeouts', () => {
  it('offers minute-based durations', () => {
    expect(TIMEOUT_OPTIONS.map(o => o.minutes)).toEqual([5, 10, 60, 1440, 10080]);
  });
  it('detects active timeouts against a clock', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(isTimeoutActive('2026-01-01T00:00:01Z', now)).toBe(true);
    expect(isTimeoutActive('2026-01-01T00:00:00Z', now)).toBe(false);
    expect(isTimeoutActive(null, now)).toBe(false);
    expect(isTimeoutActive('garbage', now)).toBe(false);
  });
  it('labels the remaining time', () => {
    const now = Date.parse('2026-01-01T00:00:00Z');
    expect(timeoutRemainingLabel('2026-01-01T00:04:10Z', now)).toBe('5m');
    expect(timeoutRemainingLabel('2026-01-01T03:00:00Z', now)).toBe('3h');
    expect(timeoutRemainingLabel('2026-01-04T00:00:00Z', now)).toBe('3d');
    expect(timeoutRemainingLabel('2025-12-31T00:00:00Z', now)).toBe('expired');
  });
});

describe('buildReportReason', () => {
  it('needs a preset; Other needs text', () => {
    expect(buildReportReason(null, 'x')).toBeNull();
    expect(buildReportReason('Other', '  ')).toBeNull();
    expect(buildReportReason('Other', ' hello ')).toBe('hello');
  });
  it('combines preset and details within 300 chars', () => {
    expect(buildReportReason('Spam', '')).toBe('Spam');
    expect(buildReportReason('Spam', 'ads')).toBe('Spam: ads');
    expect(buildReportReason('Hate', 'a'.repeat(300))).toBeNull();
    expect(buildReportReason('Other', 'a'.repeat(300))).toHaveLength(300);
  });
});

describe('excerpt', () => {
  it('collapses whitespace and truncates', () => {
    expect(excerpt('a \n b')).toBe('a b');
    expect(excerpt('x'.repeat(300), 10)).toBe('xxxxxxxxx…');
  });
});
