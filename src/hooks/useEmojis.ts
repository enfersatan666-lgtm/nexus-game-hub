import { safeMediaUrl } from '@/lib/safeUrl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useAuth, uploadPublicImage, removePublicImage } from '@/contexts/AuthContext';
import { errorMessage } from '@/lib/errors';
import { toast } from 'sonner';
import {
  isValidEmojiName, validateEmojiDimensions, validateEmojiFile,
  type CustomEmoji, type EmojiMap,
} from '@/lib/emoji';

let rtCounter = 0;

/** Reads the natural size of an image file in the browser. */
function readImageSize(file: File): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve({ width: img.naturalWidth, height: img.naturalHeight }); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('This file is not a valid image.')); };
    img.src = url;
  });
}

const emptyList: CustomEmoji[] = [];

/** Custom emojis of a server: list, realtime, upload and delete. */
export function useEmojis(serverId: string | null) {
  const { user } = useAuth();
  const [emojis, setEmojis] = useState<CustomEmoji[]>(emptyList);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const serverRef = useRef(serverId);
  serverRef.current = serverId;

  const fetchEmojis = useCallback(async () => {
    if (!serverId) { setEmojis(emptyList); return; }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('server_emojis').select('*').eq('server_id', serverId).order('name', { ascending: true });
      if (error) throw error;
      if (serverRef.current === serverId) setEmojis((data ?? []) as CustomEmoji[]);
    } catch {
      // Non-fatal: the chat keeps working with unicode emojis only.
      if (serverRef.current === serverId) setEmojis(emptyList);
    } finally {
      if (serverRef.current === serverId) setLoading(false);
    }
  }, [serverId]);

  useEffect(() => { setEmojis(emptyList); void fetchEmojis(); }, [fetchEmojis]);

  useEffect(() => {
    if (!serverId) return;
    const sub = supabase
      .channel(`server_emojis_rt_${serverId}_${++rtCounter}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'server_emojis', filter: `server_id=eq.${serverId}` }, payload => {
        const row = payload.new as CustomEmoji;
        setEmojis(prev => (prev.some(e => e.id === row.id) ? prev : [...prev, row].sort((a, b) => a.name.localeCompare(b.name))));
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'server_emojis', filter: `server_id=eq.${serverId}` }, payload => {
        const row = payload.new as CustomEmoji;
        setEmojis(prev => prev.map(e => (e.id === row.id ? row : e)).sort((a, b) => a.name.localeCompare(b.name)));
      })
      // DELETE payloads only carry the primary key, so they cannot be filtered by server.
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'server_emojis' }, payload => {
        const id = (payload.old as { id?: string }).id;
        if (id) setEmojis(prev => (prev.some(e => e.id === id) ? prev.filter(e => e.id !== id) : prev));
      })
      .subscribe();
    return () => { void supabase.removeChannel(sub); };
  }, [serverId]);

  /** Validates, uploads to the avatars bucket and inserts the row. Returns the new emoji or null. */
  const uploadEmoji = useCallback(async (rawName: string, file: File): Promise<CustomEmoji | null> => {
    if (!serverId || !user) return null;
    const name = rawName.trim().toLowerCase();
    if (!isValidEmojiName(name)) {
      toast.error('Emoji names use 2 to 32 characters: a-z, 0-9 and _.');
      return null;
    }
    if (emojis.some(e => e.name === name)) {
      toast.error(`An emoji named :${name}: already exists on this server.`);
      return null;
    }
    const fileError = validateEmojiFile(file);
    if (fileError) { toast.error(fileError); return null; }
    setUploading(true);
    try {
      const { width, height } = await readImageSize(file);
      const dimError = validateEmojiDimensions(width, height);
      if (dimError) { toast.error(dimError); return null; }

      const id = crypto.randomUUID();
      const imageUrl = await uploadPublicImage(user.id, `emoji-${id}`, file);
      const { data, error } = await supabase
        .from('server_emojis')
        .insert({ id, server_id: serverId, name, image_url: imageUrl, created_by: user.id })
        .select('*')
        .single();
      if (error) {
        void removePublicImage(user.id, `emoji-${id}`);
        throw error;
      }
      const row = data as CustomEmoji;
      setEmojis(prev => (prev.some(e => e.id === row.id) ? prev : [...prev, row].sort((a, b) => a.name.localeCompare(b.name))));
      toast.success(`:${name}: added`);
      return row;
    } catch (err) {
      toast.error(errorMessage(err, 'Failed to upload the emoji'));
      return null;
    } finally {
      setUploading(false);
    }
  }, [serverId, user, emojis]);

  const deleteEmoji = useCallback(async (emoji: CustomEmoji): Promise<boolean> => {
    const previous = emojis;
    setEmojis(prev => prev.filter(e => e.id !== emoji.id));
    const { error } = await supabase.from('server_emojis').delete().eq('id', emoji.id);
    if (error) {
      setEmojis(previous);
      toast.error(errorMessage(error, 'Failed to delete the emoji'));
      return false;
    }
    // Best-effort file cleanup: only possible for files in the caller's own folder.
    if (user && emoji.created_by === user.id) void removePublicImage(user.id, `emoji-${emoji.id}`);
    toast.success(`:${emoji.name}: deleted`);
    return true;
  }, [emojis, user]);

  // A server manager can store any string in image_url: only https (or our own storage) URLs are ever rendered.
  const shown = useMemo(() => emojis.filter(e => safeMediaUrl(e.image_url)), [emojis]);
  /** name -> url (markdown renderer). */
  const emojiMap: EmojiMap = useMemo(() => new Map(shown.map(e => [e.name, e.image_url])), [shown]);
  /** id -> emoji (reactions). */
  const emojiById = useMemo(() => new Map(shown.map(e => [e.id, e])), [shown]);

  return { emojis: shown, emojiMap, emojiById, loading, uploading, uploadEmoji, deleteEmoji, refetch: fetchEmojis };
}
