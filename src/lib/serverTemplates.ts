/**
 * Server templates used by CreateServerModal. Pure data + a pure row builder (no Supabase here).
 * 'blank' keeps the historical default behaviour (useServers.createServer creates its own defaults).
 */
import type { ChannelRow } from '@/types/database';

export type TemplateChannelType = ChannelRow['type'];

export interface TemplateChannel { name: string; type: TemplateChannelType; topic?: string }
export interface TemplateCategory { name: string; channels: TemplateChannel[] }

export type TemplateIcon = 'gamepad' | 'book' | 'party' | 'globe' | 'blank';

export interface ServerTemplate {
  id: 'gaming' | 'study' | 'friends' | 'community' | 'blank';
  label: string;
  description: string;
  icon: TemplateIcon;
  /** Channels without a category, shown first. */
  uncategorized: TemplateChannel[];
  categories: TemplateCategory[];
}

const text = (name: string, topic?: string): TemplateChannel => ({ name, type: 'text', topic });
const voice = (name: string): TemplateChannel => ({ name, type: 'voice' });

export const SERVER_TEMPLATES: readonly ServerTemplate[] = [
  {
    id: 'gaming',
    label: 'Gaming',
    description: 'Squads, clips and voice lobbies.',
    icon: 'gamepad',
    uncategorized: [],
    categories: [
      { name: 'Text', channels: [
        text('general', 'Chat about anything gaming'),
        text('looking-for-group', 'Find teammates for your next session'),
        text('clips-and-highlights', 'Share your best plays'),
      ] },
      { name: 'Voice', channels: [voice('Lobby'), voice('Squad 1'), voice('Squad 2'), voice('AFK')] },
    ],
  },
  {
    id: 'study',
    label: 'Study group',
    description: 'Focus rooms, resources and homework help.',
    icon: 'book',
    uncategorized: [],
    categories: [
      { name: 'Study', channels: [
        text('general', 'Day-to-day chat for the group'),
        text('homework-help', 'Ask questions, help each other'),
        text('resources', 'Notes, links and useful material'),
      ] },
      { name: 'Study rooms', channels: [voice('Focus room'), voice('Group study')] },
    ],
  },
  {
    id: 'friends',
    label: 'Friends hangout',
    description: 'A cozy place for you and your friends.',
    icon: 'party',
    uncategorized: [],
    categories: [
      { name: 'Hangout', channels: [
        text('general', 'Hang out and chat'),
        text('memes', 'Memes and good vibes only'),
        text('photos', 'Share your moments'),
      ] },
      { name: 'Voice', channels: [voice('Lounge'), voice('Movie night')] },
    ],
  },
  {
    id: 'community',
    label: 'Community',
    description: 'Announcements, rules and a place to meet.',
    icon: 'globe',
    uncategorized: [],
    categories: [
      { name: 'Information', channels: [
        { name: 'announcements', type: 'announcement', topic: 'Official news from the team' },
        text('rules', 'Read this before you chat'),
        text('welcome', 'Say hi to new members'),
      ] },
      { name: 'Community', channels: [
        text('general', 'Talk about anything'),
        text('introductions', 'Tell us who you are'),
        text('off-topic', 'Everything else'),
      ] },
      { name: 'Voice', channels: [voice('Lounge'), voice('Community call')] },
    ],
  },
  {
    id: 'blank',
    label: 'Blank',
    description: 'Start with the default channels.',
    icon: 'blank',
    uncategorized: [],
    categories: [],
  },
];

export const DEFAULT_TEMPLATE_ID: ServerTemplate['id'] = 'blank';

export function getTemplate(id: string): ServerTemplate {
  return SERVER_TEMPLATES.find(t => t.id === id) ?? SERVER_TEMPLATES[SERVER_TEMPLATES.length - 1];
}

/** True when the server must be built from the template (everything but Blank). */
export const isCustomTemplate = (t: ServerTemplate): boolean => t.categories.length > 0 || t.uncategorized.length > 0;

export interface CategoryInsert { server_id: string; name: string; position: number }
export interface ChannelInsert {
  server_id: string;
  name: string;
  type: TemplateChannelType;
  position: number;
  topic?: string;
  category_id?: string;
}

export const buildCategoryRows = (t: ServerTemplate, serverId: string): CategoryInsert[] =>
  t.categories.map((c, position) => ({ server_id: serverId, name: c.name, position }));

/**
 * Channel rows for a template. `categoryIds[i]` is the id of the i-th category returned by the insert
 * (same order as buildCategoryRows). Positions restart at 0 inside every category / the uncategorized list.
 */
export function buildChannelRows(t: ServerTemplate, serverId: string, categoryIds: readonly string[]): ChannelInsert[] {
  const rows: ChannelInsert[] = [];
  const push = (c: TemplateChannel, position: number, category_id?: string) => {
    const row: ChannelInsert = { server_id: serverId, name: c.name, type: c.type, position };
    if (c.topic) row.topic = c.topic;
    if (category_id) row.category_id = category_id;
    rows.push(row);
  };
  t.uncategorized.forEach((c, i) => push(c, i));
  t.categories.forEach((cat, ci) => {
    const id = categoryIds[ci];
    if (!id) throw new Error(`Missing id for category "${cat.name}"`);
    cat.channels.forEach((c, i) => push(c, i, id));
  });
  return rows;
}
