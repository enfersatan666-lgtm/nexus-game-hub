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
import { useApp } from '@/contexts/AppContext';
import { toast } from 'sonner';

interface Props {
  open: boolean;
  onClose: () => void;
  createServer: (name: string, iconUrl?: string) => Promise<any>;
}

const CreateServerModal: React.FC<Props> = ({ open, onClose, createServer }) => {
  const { setSelectedServer, setSelectedChannel } = useApp();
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
      <DialogContent className="bg-nexus-darker border-border max-w-sm">
        <DialogHeader>
          <DialogTitle className="text-foreground text-xl font-bold text-center">
            Create Your Server
          </DialogTitle>
          <p className="text-sm text-muted-foreground text-center mt-1">
            Give your server a name to get started.
          </p>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 mt-2">
          <div className="space-y-2">
            <Label htmlFor="server-name" className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Server Name
            </Label>
            <Input
              id="server-name"
              value={name}
              onChange={e => setName(e.target.value)}
              placeholder="My Awesome Server"
              className="bg-nexus-darkest border-border text-foreground placeholder:text-muted-foreground/50"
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
              className="flex-1 nexus-gradient text-primary-foreground font-semibold"
            >
              {loading ? 'Creating...' : 'Create Server'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default CreateServerModal;
