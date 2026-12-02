import { describe, it, expect } from 'vitest';
import {
  SERVER_TEMPLATES, getTemplate, isCustomTemplate, buildCategoryRows, buildChannelRows, DEFAULT_TEMPLATE_ID,
} from './serverTemplates';

describe('templates definitions', () => {
  it('exposes the five templates with unique ids', () => {
    expect(SERVER_TEMPLATES.map(t => t.id)).toEqual(['gaming', 'study', 'friends', 'community', 'blank']);
    expect(new Set(SERVER_TEMPLATES.map(t => t.id)).size).toBe(5);
  });
  it('respects DB limits and naming rules', () => {
    for (const t of SERVER_TEMPLATES) {
      const names = new Set<string>();
      for (const c of t.categories) {
        expect(c.name.length).toBeGreaterThanOrEqual(1);
        expect(c.name.length).toBeLessThanOrEqual(40);
        for (const ch of c.channels) {
          expect(ch.name.length).toBeLessThanOrEqual(60);
          if (ch.type !== 'voice') expect(ch.name).toMatch(/^[a-z0-9-]+$/);
          expect(names.has(ch.name)).toBe(false);
          names.add(ch.name);
        }
      }
    }
  });
  it('every custom template has a text channel to land on', () => {
    for (const t of SERVER_TEMPLATES.filter(isCustomTemplate)) {
      const all = [...t.uncategorized, ...t.categories.flatMap(c => c.channels)];
      expect(all.some(c => c.type !== 'voice')).toBe(true);
    }
  });
  it('Community has an announcement channel, Blank is not custom', () => {
    const community = getTemplate('community');
    expect(community.categories.flatMap(c => c.channels).some(c => c.type === 'announcement' && c.name === 'announcements')).toBe(true);
    expect(isCustomTemplate(getTemplate('blank'))).toBe(false);
    expect(getTemplate(DEFAULT_TEMPLATE_ID).id).toBe('blank');
    expect(getTemplate('unknown').id).toBe('blank');
  });
});

describe('row builders', () => {
  const t = getTemplate('community');
  it('builds categories with sequential positions', () => {
    expect(buildCategoryRows(t, 'srv').map(r => r.position)).toEqual([0, 1, 2]);
    expect(buildCategoryRows(t, 'srv').every(r => r.server_id === 'srv')).toBe(true);
  });
  it('maps channels to their category with per-category positions and topics', () => {
    const rows = buildChannelRows(t, 'srv', ['c0', 'c1', 'c2']);
    const info = rows.filter(r => r.category_id === 'c0');
    expect(info.map(r => r.position)).toEqual([0, 1, 2]);
    expect(info[0]).toMatchObject({ name: 'announcements', type: 'announcement', topic: expect.any(String) });
    expect(rows.filter(r => r.category_id === 'c2').every(r => r.type === 'voice')).toBe(true);
    expect(rows.every(r => r.server_id === 'srv')).toBe(true);
  });
  it('throws when a category id is missing', () => {
    expect(() => buildChannelRows(t, 'srv', ['c0'])).toThrow();
  });
  it('blank yields nothing', () => {
    expect(buildChannelRows(getTemplate('blank'), 'srv', [])).toEqual([]);
  });
});
