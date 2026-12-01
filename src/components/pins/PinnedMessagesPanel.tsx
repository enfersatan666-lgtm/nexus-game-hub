import React, { useState } from 'react';
import { format } from 'date-fns';
import { CornerDownRight, Pin, PinOff } from 'lucide-react';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { trimMessageContent } from '@/lib/messageGrouping';
import type { PinnedMessage } from '@/hooks/usePins';

/** Channel-header pin button + popover listing the pinned messages of the channel. */
export const PinnedMessagesPanel: React.FC<{
  pins: PinnedMessage[];
  loading: boolean;
  canPin: boolean;
  onUnpin: (messageId: string) => void;
  onJump: (messageId: string) => void;
}> = ({ pins, loading, canPin, onUnpin, onJump }) => {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="Pinned messages"
          aria-label={`Pinned messages${pins.length ? `, ${pins.length}` : ''}`}
          className={`relative rounded-md p-1.5 transition-colors hover:bg-nexus-light focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary ${open || pins.length ? 'text-primary' : 'text-muted-foreground hover:text-foreground'}`}
        >
          <Pin className="h-4 w-4" />
          {pins.length > 0 && (
            <span className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold leading-none text-primary-foreground">
              {pins.length > 99 ? '99+' : pins.length}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={12}
        className="w-[min(24rem,calc(100vw-1.5rem))] border-border bg-popover p-0 shadow-xl shadow-black/40"
      >
        <div role="dialog" aria-label="Pinned messages">
          <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <Pin className="h-4 w-4 text-primary" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-foreground">Pinned messages</h2>
          </div>
          <div className="max-h-[min(26rem,70vh)] overflow-y-auto p-2">
            {loading && pins.length === 0 && <p className="py-6 text-center text-sm text-muted-foreground">Loading pins...</p>}
            {!loading && pins.length === 0 && (
              <div className="py-8 text-center">
                <p className="text-sm text-muted-foreground">No pinned messages</p>
                <p className="mt-1 text-xs text-muted-foreground/70">
                  {canPin ? 'Use "Pin message" in a message menu to pin it here.' : 'Moderators can pin important messages here.'}
                </p>
              </div>
            )}
            <ul className="space-y-2">
              {pins.map(p => {
                const m = p.message;
                return (
                  <li key={p.id} className="rounded-md border border-border bg-nexus-darkest p-2.5">
                    <div className="flex items-baseline gap-2">
                      <span className="truncate text-sm font-semibold text-foreground">{m?.profiles?.username ?? 'Unknown'}</span>
                      {m && (
                        <time dateTime={m.created_at} className="flex-shrink-0 text-[11px] text-muted-foreground">
                          {format(new Date(m.created_at), 'PP, h:mm a')}
                        </time>
                      )}
                    </div>
                    <p className="mt-1 line-clamp-4 whitespace-pre-wrap break-words text-sm text-foreground/85 [overflow-wrap:anywhere]">
                      {m ? trimMessageContent(m.content) : 'This message is no longer available.'}
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="truncate text-[11px] text-muted-foreground">
                        Pinned by {p.pinner_name ?? 'someone'}
                      </span>
                      <div className="flex flex-shrink-0 items-center gap-1">
                        {m && (
                          <button
                            type="button"
                            onClick={() => { onJump(p.message_id); setOpen(false); }}
                            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs font-medium text-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                          >
                            <CornerDownRight className="h-3.5 w-3.5" aria-hidden="true" /> Jump to message
                          </button>
                        )}
                        {canPin && (
                          <button
                            type="button"
                            onClick={() => onUnpin(p.message_id)}
                            className="inline-flex items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-destructive/10 hover:text-destructive focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
                          >
                            <PinOff className="h-3.5 w-3.5" aria-hidden="true" /> Unpin
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
};
