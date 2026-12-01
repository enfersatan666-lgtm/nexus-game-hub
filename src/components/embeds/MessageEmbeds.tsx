import React, { useMemo, useState } from 'react';
import { useMessageAttachments } from '@/hooks/useAttachments';
import { stripPlaceholder } from '@/lib/attachments';
import { selectEmbeds } from './embedUtils';
import { InlineImageEmbed, LinkPreviewCard, YouTubeCard } from './LinkPreviewCard';

/**
 * Embeds under a message: inline images / GIFs, YouTube thumbnail cards and link preview cards for the first
 * (at most two) URLs of the text. URLs in code and the message's own attachments are skipped; each embed can
 * be hidden locally with its "x".
 */
export const MessageEmbeds: React.FC<{
  message: { id: string; content: string; status?: 'sending' | 'failed' | 'queued' };
  /** Skip generic link cards (inline images and YouTube still render): used for authors the reader muted. */
  suppressLinkCards?: boolean;
}> = ({ message, suppressLinkCards = false }) => {
  const attachments = useMessageAttachments(message.id);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const pending = message.status === 'sending' || message.status === 'failed' || message.id.startsWith('temp_');

  const attachmentUrls = useMemo(() => attachments.map(a => a.url), [attachments]);
  const embeds = useMemo(
    () => (pending ? [] : selectEmbeds(stripPlaceholder(message.content), attachmentUrls, 2, suppressLinkCards)),
    [pending, message.content, attachmentUrls, suppressLinkCards],
  );

  const visible = embeds.filter(e => !hidden.has(e.url));
  if (visible.length === 0) return null;
  const hide = (url: string) => setHidden(prev => new Set(prev).add(url));

  return (
    <div className="mt-1 flex flex-col items-start gap-1.5">
      {visible.map(embed => {
        switch (embed.type) {
          case 'image': return <InlineImageEmbed key={embed.url} embed={embed} onHide={() => hide(embed.url)} />;
          case 'youtube': return <YouTubeCard key={embed.url} embed={embed} onHide={() => hide(embed.url)} />;
          default: return <LinkPreviewCard key={embed.url} url={embed.url} onHide={() => hide(embed.url)} />;
        }
      })}
    </div>
  );
};

export default MessageEmbeds;
