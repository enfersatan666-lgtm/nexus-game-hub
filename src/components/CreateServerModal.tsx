import React, { useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import NexusLogo from '@/components/NexusLogo';
import { useApp } from '@/contexts/AppContext';
import { toast } from 'sonner';

interface Props {
  open: boolean;
  onClose: () => void;
  createServer: (name: string, iconUrl?: string) => Promise<{ id: string; name: string } | null>;
}

const CreateServerModal: React.FC<Props> = ({ open, onClose, createServer }) => {
  const { setSelectedServer } = useApp();
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setLoading(true);
    try {
      const server = await createServer(name.trim());
      if (server) {
        setSelectedServer(server.id);
        toast.success(`Server "${server.name}" created!`);
        setName('');
        onClose();
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) onClose(); }}>
      <DialogContent className="nexus-hairline bg-popover/95 backdrop-blur-xl border-border rounded-2xl max-w-sm shadow-[0_0_60px_-12px_hsl(var(--primary)/0.25)]">
        <DialogHeader>
          <div className="mx-auto mb-1 nexus-glow rounded-[28%]"><NexusLogo size={44} /></div>
          <DialogTitle className="font-display text-foreground text-xl font-bold text-center">
            Create your server
          </DialogTitle>
          <p className="text-sm text-muted-foreground text-center mt-1">
            Give your server a name to get started.
          </p>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 mt-2">
          <div className="space-y-2">
            <Label htmlFor="server-name" className="nexus-tag">
              Server Name
            </Label>
            <Input
              id="server-name"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="My Awesome Server"
              className="nexus-input h-10"
              maxLength={100}
              autoFocus
            />
          </div>
          <div className="flex gap-2 pt-2">
            <Button
              type="button"
              variant="ghost"
              className="flex-1"
              onClick={onClose}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!name.trim() || loading}
              className="flex-1 nexus-gradient text-primary-foreground font-semibold hover:nexus-glow nexus-press border-0 hover:opacity-100"
            >
              {loading ? 'Creating...' : 'Create server'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default CreateServerModal;
