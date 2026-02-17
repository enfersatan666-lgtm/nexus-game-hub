import React, { useState } from 'react';
import { Smile, Reply, MoreHorizontal } from 'lucide-react';
import { users, getInitials, getAvatarColor, type Message } from '@/data/mockData';
import { formatDistanceToNow } from 'date-fns';

interface Props {
  message: Message;
}

const MessageItem: React.FC<Props> = ({ message }) => {
  const author = users[message.authorId];
  const [hovered, setHovered] = useState(false);

  if (!author) return null;

  const roleColor = author.roles?.includes('Admin') ? 'text-nexus-red' :
    author.roles?.includes('Moderator') ? 'text-nexus-neon' :
    author.roles?.includes('VIP') ? 'text-nexus-yellow' : 'text-foreground';

  return (
    <div
      className="group relative flex gap-3 py-1 px-2 -mx-2 rounded-md hover:bg-nexus-light/20 transition-colors"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      {/* Avatar */}
      <div className="relative flex-shrink-0 mt-0.5">
        <div
          className="w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-primary-foreground"
          style={{ background: getAvatarColor(author.id) }}
        >
          {getInitials(author.username)}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-2">
          <span className={`font-semibold text-sm hover:underline cursor-pointer ${roleColor}`}>
            {author.username}
          </span>
          <span className="text-[10px] text-muted-foreground">
            {formatDistanceToNow(message.timestamp, { addSuffix: true })}
          </span>
          {message.edited && <span className="text-[10px] text-muted-foreground">(edited)</span>}
        </div>

        {/* Reply reference */}
        {message.replyTo && (
          <div className="flex items-center gap-1 text-xs text-muted-foreground mb-0.5">
            <Reply className="w-3 h-3" />
            <span className="text-primary text-xs cursor-pointer hover:underline">replying to a message</span>
          </div>
        )}

        {/* Message text */}
        <div className="text-sm text-foreground/90 leading-relaxed whitespace-pre-wrap break-words">
          {message.content.split(/(```[\s\S]*?```)/g).map((part, i) => {
            if (part.startsWith('```') && part.endsWith('```')) {
              const code = part.slice(3, -3).replace(/^\w+\n/, '');
              return (
                <pre key={i} className="bg-nexus-darkest rounded-md p-3 my-1 text-xs font-mono overflow-x-auto border border-border/50">
                  <code>{code}</code>
                </pre>
              );
            }
            return <span key={i}>{part}</span>;
          })}
        </div>

        {/* Reactions */}
        {message.reactions && message.reactions.length > 0 && (
          <div className="flex gap-1 mt-1">
            {message.reactions.map((r, i) => (
              <button
                key={i}
                className={`flex items-center gap-1 px-1.5 py-0.5 rounded-md text-xs border transition-colors ${r.reacted ? 'bg-primary/20 border-primary/40 text-primary' : 'bg-nexus-darkest border-border/50 text-muted-foreground hover:border-border'}`}
              >
                <span>{r.emoji}</span>
                <span className="font-medium">{r.count}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Hover action toolbar */}
      {hovered && (
        <div className="absolute -top-3 right-2 flex items-center gap-0.5 bg-nexus-darker border border-border/50 rounded-md shadow-lg p-0.5 animate-nexus-slide-up">
          <button className="p-1.5 hover:bg-nexus-light rounded text-muted-foreground hover:text-foreground transition-colors"><Smile className="w-4 h-4" /></button>
          <button className="p-1.5 hover:bg-nexus-light rounded text-muted-foreground hover:text-foreground transition-colors"><Reply className="w-4 h-4" /></button>
          <button className="p-1.5 hover:bg-nexus-light rounded text-muted-foreground hover:text-foreground transition-colors"><MoreHorizontal className="w-4 h-4" /></button>
        </div>
      )}
    </div>
  );
};

export default MessageItem;
