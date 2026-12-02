import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { errorMessage } from '@/lib/errors';
import { toast } from 'sonner';
import {
  sortByPosition, applyCategoryPlacements, nextCategoryPosition,
  type CategoryRow, type CategoryPlacement,
} from '@/lib/channelOrder';

/** Realtime topics must be unique per hook instance: supabase-js hands back the SAME channel for a repeated topic, and removing it on unmount would silence the other instances. */
let rtCounter = 0;

/** channel_categories CRUD + realtime (contract: docs/schema-0004.md). Degrades to "no categories" if the table is missing. */
export function useCategories(serverId: string | null) {
  const [categories, setCategories] = useState<CategoryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const ref = useRef<CategoryRow[]>([]);
  ref.current = categories;

  const fetchCategories = useCallback(async () => {
    if (!serverId) { setCategories([]); return; }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from('channel_categories')
        .select('*')
        .eq('server_id', serverId)
        .order('position', { ascending: true });
      if (error) throw error;
      setCategories(sortByPosition((data ?? []) as CategoryRow[]));
    } catch {
      setCategories([]); // table not migrated yet or no access: the sidebar simply shows no categories
    } finally {
      setLoading(false);
    }
  }, [serverId]);

  useEffect(() => { void fetchCategories(); }, [fetchCategories]);

  useEffect(() => {
    if (!serverId) return;
    const sub = supabase
      .channel(`categories:${serverId}:${++rtCounter}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'channel_categories', filter: `server_id=eq.${serverId}` },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const row = payload.new as CategoryRow;
            setCategories(prev => (prev.some(c => c.id === row.id) ? prev : sortByPosition([...prev, row])));
          } else if (payload.eventType === 'UPDATE') {
            const row = payload.new as CategoryRow;
            setCategories(prev => sortByPosition(prev.map(c => (c.id === row.id ? { ...c, ...row } : c))));
          } else if (payload.eventType === 'DELETE') {
            const id = (payload.old as { id?: string }).id;
            if (id) setCategories(prev => prev.filter(c => c.id !== id));
          }
        })
      .subscribe();
    return () => { supabase.removeChannel(sub); };
  }, [serverId]);

  const createCategory = useCallback(async (name: string): Promise<CategoryRow | null> => {
    if (!serverId) return null;
    try {
      const { data, error } = await supabase
        .from('channel_categories')
        .insert({ server_id: serverId, name: name.trim(), position: nextCategoryPosition(ref.current) })
        .select()
        .single();
      if (error) throw error;
      const row = data as CategoryRow;
      setCategories(prev => (prev.some(c => c.id === row.id) ? prev : sortByPosition([...prev, row])));
      return row;
    } catch (err: unknown) {
      toast.error('Failed to create category: ' + errorMessage(err));
      return null;
    }
  }, [serverId]);

  const renameCategory = useCallback(async (id: string, name: string): Promise<boolean> => {
    const prev = ref.current;
    setCategories(p => p.map(c => (c.id === id ? { ...c, name: name.trim() } : c)));
    const { error } = await supabase.from('channel_categories').update({ name: name.trim() }).eq('id', id);
    if (error) {
      setCategories(prev);
      toast.error('Failed to rename category: ' + errorMessage(error));
      return false;
    }
    return true;
  }, []);

  /** Deleting keeps the channels (FK on delete set null); the caller should refetch channels. */
  const deleteCategory = useCallback(async (id: string): Promise<boolean> => {
    const { error } = await supabase.from('channel_categories').delete().eq('id', id);
    if (error) {
      toast.error('Failed to delete category: ' + errorMessage(error));
      return false;
    }
    setCategories(p => p.filter(c => c.id !== id));
    return true;
  }, []);

  /** Optimistic batch reorder with rollback. */
  const reorderCategories = useCallback(async (placements: CategoryPlacement[]): Promise<boolean> => {
    if (placements.length === 0) return true;
    const snapshot = ref.current;
    setCategories(p => sortByPosition(applyCategoryPlacements(p, placements)));
    const results = await Promise.all(
      placements.map(p => supabase.from('channel_categories').update({ position: p.position }).eq('id', p.id)),
    );
    const failed = results.find(r => r.error);
    if (failed?.error) {
      setCategories(snapshot);
      toast.error('Failed to reorder categories: ' + errorMessage(failed.error));
      return false;
    }
    return true;
  }, []);

  return { categories, loading, createCategory, renameCategory, deleteCategory, reorderCategories, refetch: fetchCategories };
}
