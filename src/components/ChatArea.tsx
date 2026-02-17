import React, { useState, useRef, useEffect } from 'react';
import { Hash, Bell, Pin, Users, Search, PlusCircle, Smile, Gift, Sticker, SendHorizontal } from 'lucide-react';
import { useApp } from '@/contexts/AppContext';
import { messages as allMessages, users, getInitials, getAvatarColor } from '@/data/mockData';
import MessageItem from './MessageItem';

const ChatArea: React.FC = () => {
  const { activeChannelId, getActiveServer, toggleMembersSidebar } = useApp();
  const server = getActiveServer();
  const channel = server?.channels.find(c => c.id === activeChannelId);
  const channelMessages = allMessages.filter(m => m.channelId === activeChannelId);
  const [input, setInput] = useState('');
  const [localMessages, setLocalMessages] = useState(channelMessages);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setLocalMessages(allMessages.filter(m => m.channelId === activeChannelId));
  }, [activeChannelId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [localMessages]);

  const handleSend = (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim()) return;
    const newMsg = {
      id: `m${Date.now()}`,
      content: input.trim(),
      authorId: 'u1',
      channelId: activeChannelId,
      timestamp: new Date(),
    };
    setLocalMessages(prev => [...prev, newMsg]);
    setInput('');
  };

  if (!channel) return <div className="flex-1 bg-background flex items-center justify-center text-muted-foreground">Select a channel</div>;

  return (
    <div className="flex-1 flex flex-col bg-background min-w-0">
      {/* Channel header */}
      <div className="h-12 min-h-[48px] px-4 flex items-center gap-3 border-b border-border/50 shadow-sm">
        <Hash className="w-5 h-5 text-muted-foreground" />
        <span className="font-semibold text-foreground text-sm">{channel.name}</span>
        {channel.topic && (
          <>
            <div className="w-px h-5 bg-border" />
            <span className="text-xs text-muted-foreground truncate">{channel.topic}</span>
          </>
        )}
        <div className="ml-auto flex items-center gap-3">
          <button className="text-muted-foreground hover:text-foreground transition-colors"><Bell className="w-4 h-4" /></button>
          <button className="text-muted-foreground hover:text-foreground transition-colors"><Pin className="w-4 h-4" /></button>
          <button onClick={toggleMembersSidebar} className="text-muted-foreground hover:text-foreground transition-colors"><Users className="w-4 h-4" /></button>
          <div className="relative">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <input className="bg-nexus-darkest rounded-md pl-7 pr-2 py-1 text-xs text-foreground w-36 placeholder:text-muted-foreground/50 focus:outline-none focus:ring-1 focus:ring-primary/50" placeholder="Search" />
          </div>
        </div>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-1">
        {/* Welcome message */}
        <div className="mb-6">
          <div className="w-16 h-16 rounded-full bg-nexus-light flex items-center justify-center mb-3">
            <Hash className="w-8 h-8 text-foreground" />
          </div>
          <h2 className="text-2xl font-bold text-foreground">Welcome to #{channel.name}!</h2>
          <p className="text-sm text-muted-foreground mt-1">{channel.topic || `This is the start of the #${channel.name} channel.`}</p>
        </div>

        {localMessages.map(msg => (
          <MessageItem key={msg.id} message={msg} />
        ))}
        <div ref={bottomRef} />
      </div>

      {/* Typing indicator */}
      <div className="px-4 h-6 flex items-center">
        <div className="flex items-center gap-1">
          <div className="flex gap-0.5">
            <span className="w-1.5 h-1.5 rounded-full bg-foreground" style={{ animation: 'nexus-typing 1.4s ease-in-out infinite' }} />
            <span className="w-1.5 h-1.5 rounded-full bg-foreground" style={{ animation: 'nexus-typing 1.4s ease-in-out 0.2s infinite' }} />
            <span className="w-1.5 h-1.5 rounded-full bg-foreground" style={{ animation: 'nexus-typing 1.4s ease-in-out 0.4s infinite' }} />
          </div>
          <span className="text-xs text-muted-foreground ml-1">ShadowBlade is typing...</span>
        </div>
      </div>

      {/* Message input */}
      <form onSubmit={handleSend} className="px-4 pb-4">
        <div className="flex items-center gap-2 bg-nexus-light rounded-lg px-3 py-2">
          <button type="button" className="text-muted-foreground hover:text-foreground transition-colors"><PlusCircle className="w-5 h-5" /></button>
          <input
            value={input}
            onChange={e => setInput(e.target.value)}
            placeholder={`Message #${channel.name}`}
            className="flex-1 bg-transparent text-sm text-foreground placeholder:text-muted-foreground/50 focus:outline-none"
          />
          <button type="button" className="text-muted-foreground hover:text-foreground transition-colors"><Gift className="w-5 h-5" /></button>
          <button type="button" className="text-muted-foreground hover:text-foreground transition-colors"><Sticker className="w-5 h-5" /></button>
          <button type="button" className="text-muted-foreground hover:text-foreground transition-colors"><Smile className="w-5 h-5" /></button>
          {input.trim() && (
            <button type="submit" className="text-primary hover:text-accent-glow transition-colors"><SendHorizontal className="w-5 h-5" /></button>
          )}
        </div>
      </form>
    </div>
  );
};

export default ChatArea;
