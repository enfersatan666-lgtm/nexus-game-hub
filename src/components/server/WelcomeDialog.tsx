import React from 'react';
import { Hash, Megaphone } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import NexusLogo from '@/components/NexusLogo';

interface WelcomeChannel { id: string; name: string; type: 'text' | 'voice' | 'announcement' }

interface WelcomeDialogProps {
  open: boolean;
  serverName: string;
  title: string | null;
  message: string | null;
  channels: WelcomeChannel[];
  onOpenChannel: (channelId: string) => void;
  onDismiss: () => void;
}

/** One-time "Welcome to <server>" dialog with the server's text channels as quick links. */
const WelcomeDialog: React.FC<WelcomeDialogProps> = ({ open, serverName, title, message, channels, onOpenChannel, onDismiss }) => (
  <Dialog open={open} onOpenChange={o => { if (!o) onDismiss(); }}>
    <DialogContent className="nexus-hairline bg-popover/95 backdrop-blur-xl border-border rounded-2xl max-w-md shadow-[0_0_60px_-12px_hsl(var(--primary)/0.25)]">
      <DialogHeader>
        <div className="mx-auto mb-1 nexus-glow rounded-[28%]"><NexusLogo size={44} /></div>
        <DialogTitle className="font-display text-foreground text-xl font-bold text-center">
          {title?.trim() || `Welcome to ${serverName}`}
        </DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground text-center whitespace-pre-wrap break-words">
          {message?.trim() || `You are now part of ${serverName}. Here is where to start.`}
        </DialogDescription>
      </DialogHeader>

      {channels.length > 0 && (
        <div className="space-y-1.5">
          <p className="nexus-tag">Start here</p>
          <ul className="max-h-48 overflow-y-auto space-y-0.5">
            {channels.map(c => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => { onOpenChannel(c.id); onDismiss(); }}
                  className="nexus-row w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-sm text-secondary-foreground hover:text-primary"
                >
                  {c.type === 'announcement' ? <Megaphone className="w-4 h-4 flex-shrink-0" /> : <Hash className="w-4 h-4 flex-shrink-0" />}
                  <span className="truncate">{c.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Button onClick={onDismiss} className="w-full nexus-gradient text-primary-foreground font-semibold hover:nexus-glow nexus-press border-0 hover:opacity-100">
        Got it
      </Button>
    </DialogContent>
  </Dialog>
);

export default WelcomeDialog;
