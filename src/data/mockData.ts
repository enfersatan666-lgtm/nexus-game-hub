export interface User {
  id: string;
  username: string;
  discriminator: string;
  avatar: string;
  status: 'online' | 'idle' | 'dnd' | 'offline';
  customStatus?: string;
  game?: string;
  roles?: string[];
}

export interface Message {
  id: string;
  content: string;
  authorId: string;
  channelId: string;
  timestamp: Date;
  reactions?: { emoji: string; count: number; reacted: boolean }[];
  replyTo?: string;
  edited?: boolean;
  attachmentUrl?: string;
}

export interface Channel {
  id: string;
  name: string;
  type: 'text' | 'voice' | 'announcement';
  topic?: string;
  unread?: boolean;
  mentionCount?: number;
}

export interface Server {
  id: string;
  name: string;
  icon: string;
  channels: Channel[];
  members: string[];
}

export const currentUser: User = {
  id: 'u1',
  username: 'NexusGamer',
  discriminator: '0001',
  avatar: '',
  status: 'online',
  customStatus: '🎮 In a match',
};

export const users: Record<string, User> = {
  u1: currentUser,
  u2: { id: 'u2', username: 'ShadowBlade', discriminator: '7721', avatar: '', status: 'online', game: 'Valorant', roles: ['Admin'] },
  u3: { id: 'u3', username: 'PixelQueen', discriminator: '3344', avatar: '', status: 'idle', customStatus: '🎨 Drawing', roles: ['Moderator'] },
  u4: { id: 'u4', username: 'TurboRacer', discriminator: '9910', avatar: '', status: 'dnd', game: 'Forza Horizon 5', roles: ['VIP'] },
  u5: { id: 'u5', username: 'CyberNinja', discriminator: '5500', avatar: '', status: 'online', roles: ['Member'] },
  u6: { id: 'u6', username: 'LootHunter', discriminator: '2288', avatar: '', status: 'offline', roles: ['Member'] },
  u7: { id: 'u7', username: 'NovaStrike', discriminator: '4411', avatar: '', status: 'online', game: 'Apex Legends', roles: ['Member'] },
  u8: { id: 'u8', username: 'FrostByte', discriminator: '6677', avatar: '', status: 'idle', roles: ['Member'] },
};

export const servers: Server[] = [
  {
    id: 's1',
    name: 'Nexus Gaming Hub',
    icon: 'N',
    channels: [
      { id: 'c1', name: 'general', type: 'text', topic: 'General chat for all gamers', unread: true, mentionCount: 3 },
      { id: 'c2', name: 'announcements', type: 'announcement', topic: 'Important server updates' },
      { id: 'c3', name: 'game-chat', type: 'text', topic: 'Discuss your favorite games' },
      { id: 'c4', name: 'strategy', type: 'text', topic: 'Share tips and strategies' },
      { id: 'c5', name: 'off-topic', type: 'text', topic: 'Anything goes!' },
      { id: 'vc1', name: 'General Voice', type: 'voice' },
      { id: 'vc2', name: 'Squad Up', type: 'voice' },
      { id: 'vc3', name: 'Competitive', type: 'voice' },
      { id: 'vc4', name: 'Music & Chill', type: 'voice' },
    ],
    members: ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8'],
  },
  {
    id: 's2',
    name: 'Valorant Pros',
    icon: 'V',
    channels: [
      { id: 'c6', name: 'general', type: 'text', topic: 'Valorant discussion' },
      { id: 'c7', name: 'clips', type: 'text', topic: 'Share your best clips' },
      { id: 'vc5', name: 'Ranked Queue', type: 'voice' },
    ],
    members: ['u1', 'u2', 'u5', 'u7'],
  },
  {
    id: 's3',
    name: 'Minecraft Builders',
    icon: 'M',
    channels: [
      { id: 'c8', name: 'builds', type: 'text', topic: 'Show off your builds' },
      { id: 'c9', name: 'redstone', type: 'text', topic: 'Redstone engineering' },
      { id: 'vc6', name: 'Building Together', type: 'voice' },
    ],
    members: ['u1', 'u3', 'u4', 'u6', 'u8'],
  },
];

export const messages: Message[] = [
  { id: 'm1', content: 'Hey everyone! Welcome to Nexus Gaming Hub! 🎮', authorId: 'u2', channelId: 'c1', timestamp: new Date(Date.now() - 7200000) },
  { id: 'm2', content: 'This server looks amazing! Love the setup.', authorId: 'u3', channelId: 'c1', timestamp: new Date(Date.now() - 6800000), reactions: [{ emoji: '🔥', count: 3, reacted: true }, { emoji: '💯', count: 2, reacted: false }] },
  { id: 'm3', content: 'Anyone down for some ranked later tonight?', authorId: 'u5', channelId: 'c1', timestamp: new Date(Date.now() - 5400000) },
  { id: 'm4', content: "I'm in! Let me finish this match first.", authorId: 'u7', channelId: 'c1', timestamp: new Date(Date.now() - 5200000), replyTo: 'm3' },
  { id: 'm5', content: "Just hit Diamond! Let's gooo 🏆", authorId: 'u4', channelId: 'c1', timestamp: new Date(Date.now() - 3600000), reactions: [{ emoji: '🎉', count: 5, reacted: true }, { emoji: '👏', count: 4, reacted: false }] },
  { id: 'm6', content: 'Congrats! That grind paid off.', authorId: 'u2', channelId: 'c1', timestamp: new Date(Date.now() - 3400000), replyTo: 'm5' },
  { id: 'm7', content: "```js\nconsole.log('Hello Nexus!');\n```\nCheck out this bot I'm working on for the server.", authorId: 'u3', channelId: 'c1', timestamp: new Date(Date.now() - 1800000) },
  { id: 'm8', content: 'New tournament this weekend! Sign up in #strategy 🎯', authorId: 'u2', channelId: 'c1', timestamp: new Date(Date.now() - 900000) },
  { id: 'm9', content: 'GG everyone, what a session! See you all tomorrow.', authorId: 'u5', channelId: 'c1', timestamp: new Date(Date.now() - 300000) },
  { id: 'm10', content: "Who's streaming tonight? I need some background entertainment while I grind.", authorId: 'u8', channelId: 'c1', timestamp: new Date(Date.now() - 60000) },
];

export const getInitials = (name: string) => name.slice(0, 2).toUpperCase();
export const getAvatarColor = (id: string) => {
  const colors = [
    'hsl(235, 86%, 65%)', 'hsl(139, 47%, 44%)', 'hsl(38, 96%, 54%)',
    'hsl(0, 84%, 60%)', 'hsl(197, 100%, 50%)', 'hsl(280, 70%, 60%)',
    'hsl(160, 60%, 45%)', 'hsl(340, 80%, 55%)',
  ];
  const idx = parseInt(id.replace(/\D/g, ''), 10) % colors.length;
  return colors[idx];
};
