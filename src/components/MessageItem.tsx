import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';
import { fr } from 'date-fns/locale';
import { toast } from 'sonner';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { getInitials, getAvatarColor } from '@/data/mockData';
import { isStaff } from '@/hooks/useMembers';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import type { MessageWithProfile, MemberRole } from '@/types/database';

interface Props {
  message: MessageWithProfile;
  /** Rôle de l'utilisateur courant dans le serveur (pour la modération). */
  myRole?: MemberRole | null;
  /** Suppression via useMessages().deleteMessage ; à défaut, suppression directe. */
  onDelete?: (messageId: string) => void | Promise<void>;
}

const MessageItem: React.FC<Props> = ({ message, myRole = null, onDelete }) => {
  const { user } = useAuth();
  const [hovered, setHovered] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const profile = message.profiles;
  const username = profile?.username ?? 'Inconnu';
  const canDelete = user?.id === message.user_id || isStaff(myRole);

  const handleDelete = async () => {
    setConfirmOpen(false);
    if (onDelete) { await onDelete(message.id); return; }
    const { error } = await supabase.from('messages').delete().eq('id', message.id);
    if (error) toast.error('Échec de la suppression du message');
  };

  return (
    <div
      className="group relative flex gap-3 py-1 px-2 -mx-2 rounded-md hover:bg-nexus-light/20 transition-colors"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div className="relative flex-shrink-0 mt-0.5">
        {profile?.avatar_url ? (
          <img src={profile.avatar_url} alt={username} className="w-10 h-10 rounded-full object-cover" />
        ) : (
          <div
            className="w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold text-primary-foreground"
            style={{ background: getAvatarColor(message.user_id) }}
          >
            {getInitials(username)}
          </div>
        )}
      </div>

      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-2">
          <span className="font-semibold text-sm text-foreground hover:underline cursor-pointer">{username}</span>
          <span className="text-[10px] text-muted-foreground">
            {formatDistanceToNow(new Date(message.created_at), { addSuffix: true, locale: fr })}
          </span>
          {message.edited && <span className="text-[10px] text-muted-foreground italic">(modifié)</span>}
        </div>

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
      </div>

      {hovered && canDelete && (
        <div className="absolute -top-3 right-2 flex items-center gap-0.5 bg-nexus-darker border border-border/50 rounded-md shadow-lg p-0.5 animate-nexus-slide-up">
          <button
            onClick={() => setConfirmOpen(true)}
            className="flex items-center gap-1 px-1.5 py-1 hover:bg-nexus-light rounded text-xs text-muted-foreground hover:text-destructive transition-colors"
            title="Supprimer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Supprimer
          </button>
        </div>
      )}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent className="bg-nexus-darker border-border/50">
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer le message</AlertDialogTitle>
            <AlertDialogDescription>
              Cette action est irréversible. Le message de {username} sera définitivement supprimé.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default MessageItem;
