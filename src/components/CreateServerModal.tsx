import React, { useState } from 'react';
import { Gamepad2, BookOpen, PartyPopper, Globe, LayoutTemplate } from 'lucide-react';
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
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import {
  SERVER_TEMPLATES, DEFAULT_TEMPLATE_ID, getTemplate, isCustomTemplate, buildCategoryRows, buildChannelRows,
  type ServerTemplate, type TemplateIcon,
} from '@/lib/serverTemplates';
import { toast } from 'sonner';

interface Props {
  open: boolean;
  onClose: () => void;
  createServer: (name: string, iconUrl?: string) => Promise<{ id: string; name: string } | null>;
  /** Reloads the server list (used after a template build, which bypasses createServer). */
  refetchServers?: () => Promise<unknown> | void;
}

const TEMPLATE_ICONS: Record<TemplateIcon, React.ComponentType<{ className?: string }>> = {
  gamepad: Gamepad2,
  book: BookOpen,
  party: PartyPopper,
  globe: Globe,
  blank: LayoutTemplate,
};

/**
 * Template flow: server insert -> owner member -> categories -> channels.
 * Any failure after the server insert removes the half-built server.
 */
async function createServerFromTemplate(name: string, template: ServerTemplate): Promise<{ id: string; name: string; firstTextChannelId: string | null } | null> {
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    toast.error('Authentication error. Please log in again.');
    return null;
  }
  let serverId: string | null = null;
  try {
    const { data: server, error: serverError } = await supabase
      .from('servers').insert({ name, icon_url: null, owner_id: user.id }).select().single();
    if (serverError) throw serverError;
    serverId = server.id as string;

    const { error: memberError } = await supabase
      .from('server_members').insert({ server_id: serverId, user_id: user.id, role: 'owner' });
    if (memberError) throw memberError;

    let categoryIds: string[] = [];
    const categoryRows = buildCategoryRows(template, serverId);
    if (categoryRows.length > 0) {
      const { data: cats, error: catError } = await supabase
        .from('channel_categories').insert(categoryRows).select('id, position');
      if (catError) throw catError;
      categoryIds = (cats ?? [])
        .sort((a: { position: number }, b: { position: number }) => a.position - b.position)
        .map((c: { id: string }) => c.id);
    }

    const channelRows = buildChannelRows(template, serverId, categoryIds);
    let firstTextChannelId: string | null = null;
    if (channelRows.length > 0) {
      const { data: chans, error: chError } = await supabase
        .from('channels').insert(channelRows).select('id, type, position, category_id');
      if (chError) throw chError;
      // first text-like channel in display order (uncategorized first, then categories in order)
      const catOrder = new Map(categoryIds.map((id, i) => [id, i]));
      const rank = (c: { category_id: string | null }) => (c.category_id ? (catOrder.get(c.category_id) ?? 0) + 1 : 0);
      firstTextChannelId = ((chans ?? []) as { id: string; type: string; position: number; category_id: string | null }[])
        .filter(c => c.type !== 'voice')
        .sort((a, b) => rank(a) - rank(b) || a.position - b.position)[0]?.id ?? null;
    }
    return { id: serverId, name: server.name as string, firstTextChannelId };
  } catch (err: unknown) {
    if (serverId) await supabase.from('servers').delete().eq('id', serverId);
    toast.error('Failed to create server: ' + errorMessage(err));
    return null;
  }
}

const CreateServerModal: React.FC<Props> = ({ open, onClose, createServer, refetchServers }) => {
  const { setSelectedServer, setSelectedChannel, notifyServersChanged } = useApp();
  const [name, setName] = useState('');
  const [templateId, setTemplateId] = useState<ServerTemplate['id']>(DEFAULT_TEMPLATE_ID);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setLoading(true);
    try {
      const template = getTemplate(templateId);
      let created: { id: string; name: string } | null;
      let landOn: string | null = null;
      if (isCustomTemplate(template)) {
        const result = await createServerFromTemplate(name.trim(), template);
        created = result;
        landOn = result?.firstTextChannelId ?? null;
        if (result) {
          if (refetchServers) await refetchServers(); else notifyServersChanged();
        }
      } else {
        // Blank: historical behaviour (default channels created by useServers)
        created = await createServer(name.trim());
      }
      if (created) {
        setSelectedServer(created.id);
        if (landOn) setSelectedChannel(landOn);
        toast.success(`Server "${created.name}" created!`);
        setName('');
        setTemplateId(DEFAULT_TEMPLATE_ID);
        onClose();
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={v => { if (!v) onClose(); }}>
      <DialogContent className="nexus-hairline bg-popover/95 backdrop-blur-xl border-border rounded-2xl max-w-md shadow-[0_0_60px_-12px_hsl(var(--primary)/0.25)]">
        <DialogHeader>
          <div className="mx-auto mb-1 nexus-glow rounded-[28%]"><NexusLogo size={44} /></div>
          <DialogTitle className="font-display text-foreground text-xl font-bold text-center">
            Create your server
          </DialogTitle>
          <p className="text-sm text-muted-foreground text-center mt-1">
            Pick a template and give your server a name.
          </p>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4 mt-2">
          <div className="space-y-2" role="radiogroup" aria-label="Server template">
            <Label className="nexus-tag">Template</Label>
            <div className="grid grid-cols-2 gap-1.5">
              {SERVER_TEMPLATES.map(t => {
                const Icon = TEMPLATE_ICONS[t.icon];
                const selected = templateId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => setTemplateId(t.id)}
                    className={`flex items-start gap-2.5 px-3 py-2 rounded-xl border text-left transition-all nexus-press ${selected ? 'border-primary/70 bg-primary/10 nexus-glow-sm' : 'border-border bg-nexus-raised hover:border-nexus-border-strong'}`}
                  >
                    <Icon className={`w-4 h-4 mt-0.5 flex-shrink-0 ${selected ? 'text-primary' : 'text-muted-foreground'}`} />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium text-foreground truncate">{t.label}</span>
                      <span className="block text-[11px] leading-snug text-muted-foreground">{t.description}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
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
