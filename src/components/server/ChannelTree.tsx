import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { groupChannels, type CategoryRow, type ChannelWithCategory } from '@/lib/channelOrder';
import { loadCollapsed, saveCollapsed } from './serverStorage';

type Drag = { kind: 'channel' | 'category'; id: string };
type Hint =
  | { kind: 'channel' | 'category'; id: string; pos: 'before' | 'after' }
  | { kind: 'bucket'; categoryId: string | null };

interface ChannelTreeProps {
  serverId: string;
  channels: ChannelWithCategory[];
  categories: CategoryRow[];
  canManage: boolean;
  /** A channel filter is active: everything is expanded and drag & drop is disabled. */
  searching: boolean;
  /** Channels that stay visible inside a collapsed category (active / unread). */
  keepVisible?: (ch: ChannelWithCategory) => boolean;
  renderChannel: (ch: ChannelWithCategory) => React.ReactNode;
  onMoveChannel: (channelId: string, categoryId: string | null, beforeId: string | null) => void;
  onMoveCategory: (categoryId: string, beforeId: string | null) => void;
  onMoveCategoryBy: (categoryId: string, delta: -1 | 1) => void;
  onAddChannel: (categoryId: string | null) => void;
  onRenameCategory: (category: CategoryRow) => void;
  onDeleteCategory: (category: CategoryRow) => void;
}

const lineClass = (pos: 'before' | 'after') =>
  `after:content-[''] after:absolute after:left-1 after:right-1 after:h-0.5 after:rounded-full after:bg-primary after:shadow-[0_0_8px_hsl(var(--primary))] ${pos === 'before' ? 'after:top-0' : 'after:bottom-0'}`;

const ChannelTree: React.FC<ChannelTreeProps> = ({
  serverId, channels, categories, canManage, searching, keepVisible, renderChannel,
  onMoveChannel, onMoveCategory, onMoveCategoryBy, onAddChannel, onRenameCategory, onDeleteCategory,
}) => {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => loadCollapsed(serverId));
  const [hint, setHint] = useState<Hint | null>(null);
  const [dragging, setDragging] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);

  useEffect(() => { setCollapsed(loadCollapsed(serverId)); }, [serverId]);

  const toggle = useCallback((id: string) => {
    setCollapsed(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      saveCollapsed(serverId, next);
      return next;
    });
  }, [serverId]);

  const { uncategorized, groups } = useMemo(() => groupChannels(channels, categories), [channels, categories]);
  const dnd = canManage && !searching;

  const endDrag = () => { dragRef.current = null; setDragging(null); setHint(null); };
  const startDrag = (e: React.DragEvent, d: Drag) => {
    e.stopPropagation();
    dragRef.current = d;
    setDragging(d);
    e.dataTransfer.effectAllowed = 'move';
    try { e.dataTransfer.setData('text/plain', d.id); } catch { /* some browsers restrict */ }
  };

  const posOf = (e: React.DragEvent): 'before' | 'after' => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    return e.clientY < r.top + r.height / 2 ? 'before' : 'after';
  };
  const setHintIfChanged = (next: Hint) =>
    setHint(prev => (prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next));

  /* ---- channel rows (drop target for channel drags) ---- */
  const channelHandlers = (ch: ChannelWithCategory, bucket: ChannelWithCategory[], categoryId: string | null) => ({
    draggable: dnd,
    onDragStart: dnd ? (e: React.DragEvent) => startDrag(e, { kind: 'channel', id: ch.id }) : undefined,
    onDragEnd: dnd ? endDrag : undefined,
    onDragOver: dnd ? (e: React.DragEvent) => {
      const d = dragRef.current;
      if (!d || d.kind !== 'channel') return;
      e.preventDefault(); e.stopPropagation();
      e.dataTransfer.dropEffect = 'move';
      if (d.id !== ch.id) setHintIfChanged({ kind: 'channel', id: ch.id, pos: posOf(e) });
    } : undefined,
    onDrop: dnd ? (e: React.DragEvent) => {
      const d = dragRef.current;
      if (!d || d.kind !== 'channel') return;
      e.preventDefault(); e.stopPropagation();
      const pos = posOf(e);
      endDrag();
      if (d.id === ch.id) return;
      let beforeId: string | null = ch.id;
      if (pos === 'after') {
        const rest = bucket.filter(c => c.id !== d.id);
        beforeId = rest[rest.findIndex(c => c.id === ch.id) + 1]?.id ?? null;
      }
      onMoveChannel(d.id, categoryId, beforeId);
    } : undefined,
  });

  /* ---- bucket (category body / uncategorized zone): drop = append ---- */
  const bucketHandlers = (categoryId: string | null) => ({
    onDragOver: dnd ? (e: React.DragEvent) => {
      const d = dragRef.current;
      if (!d || d.kind !== 'channel') return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      setHintIfChanged({ kind: 'bucket', categoryId });
    } : undefined,
    onDrop: dnd ? (e: React.DragEvent) => {
      const d = dragRef.current;
      if (!d || d.kind !== 'channel') return;
      e.preventDefault();
      endDrag();
      onMoveChannel(d.id, categoryId, null);
    } : undefined,
  });

  const renderRow = (ch: ChannelWithCategory, bucket: ChannelWithCategory[], categoryId: string | null) => {
    const h = hint && hint.kind === 'channel' && hint.id === ch.id ? hint : null;
    return (
      <div
        key={ch.id}
        {...channelHandlers(ch, bucket, categoryId)}
        className={`relative ${dragging?.id === ch.id ? 'opacity-40' : ''} ${h ? lineClass(h.pos) : ''}`}
      >
        {renderChannel(ch)}
      </div>
    );
  };

  const bucketActive = (categoryId: string | null) => hint?.kind === 'bucket' && hint.categoryId === categoryId;

  const showUncategorized = uncategorized.length > 0 || (dnd && dragging?.kind === 'channel');

  return (
    <div className="space-y-1">
      {showUncategorized && (
        <div
          {...bucketHandlers(null)}
          className={`rounded-lg transition-colors ${uncategorized.length === 0 ? 'min-h-8 border border-dashed border-border' : ''} ${bucketActive(null) ? 'bg-primary/8' : ''}`}
        >
          {uncategorized.map(ch => renderRow(ch, uncategorized, null))}
          {uncategorized.length === 0 && <p className="px-3 py-1.5 text-[11px] text-muted-foreground">Drop here to remove the category</p>}
        </div>
      )}

      {groups.map(({ category, channels: list }) => {
        if (searching && list.length === 0) return null;
        const isCollapsed = !searching && collapsed.has(category.id);
        const visible = isCollapsed ? list.filter(c => keepVisible?.(c)) : list;
        const headHint = hint && hint.kind === 'category' && hint.id === category.id ? hint : null;
        const header = (
          <div
            draggable={dnd}
            onDragStart={dnd ? e => startDrag(e, { kind: 'category', id: category.id }) : undefined}
            onDragEnd={dnd ? endDrag : undefined}
            onDragOver={dnd ? e => {
              const d = dragRef.current;
              if (!d) return;
              if (d.kind === 'category') {
                e.preventDefault(); e.stopPropagation();
                e.dataTransfer.dropEffect = 'move';
                if (d.id !== category.id) setHintIfChanged({ kind: 'category', id: category.id, pos: posOf(e) });
              }
              // channel drags bubble to the category block (append)
            } : undefined}
            onDrop={dnd ? e => {
              const d = dragRef.current;
              if (!d || d.kind !== 'category') return;
              e.preventDefault(); e.stopPropagation();
              const pos = posOf(e);
              endDrag();
              if (d.id === category.id) return;
              let beforeId: string | null = category.id;
              if (pos === 'after') {
                const rest = categories.filter(c => c.id !== d.id).sort((a, b) => a.position - b.position);
                beforeId = rest[rest.findIndex(c => c.id === category.id) + 1]?.id ?? null;
              }
              onMoveCategory(d.id, beforeId);
            } : undefined}
            className={`relative flex items-center gap-1 px-1 py-1 group/section ${dragging?.id === category.id ? 'opacity-40' : ''} ${headHint ? lineClass(headHint.pos) : ''}`}
          >
            <button
              type="button"
              onClick={() => toggle(category.id)}
              aria-expanded={!isCollapsed}
              className="flex items-center gap-1 flex-1 min-w-0 nexus-tag hover:!text-foreground transition-colors"
            >
              <ChevronDown className={`w-3 h-3 flex-shrink-0 transition-transform duration-200 ${isCollapsed ? '-rotate-90' : ''}`} />
              <span className="truncate">{category.name}</span>
            </button>
            {canManage && (
              <button
                type="button"
                onClick={() => onAddChannel(category.id)}
                aria-label={`Create channel in ${category.name}`}
                title="Create channel"
                className="w-5 h-5 rounded-md flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-primary/10 transition-colors nexus-press"
              >
                <Plus className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        );

        return (
          <div
            key={category.id}
            {...bucketHandlers(category.id)}
            className={`rounded-lg transition-colors ${bucketActive(category.id) ? 'bg-primary/8' : ''}`}
          >
            {canManage ? (
              <ContextMenu>
                <ContextMenuTrigger asChild>{header}</ContextMenuTrigger>
                <ContextMenuContent className="w-52 bg-nexus-darkest border-border/50">
                  <ContextMenuItem onSelect={() => onRenameCategory(category)}>Rename category</ContextMenuItem>
                  <ContextMenuItem onSelect={() => onAddChannel(category.id)}>Create channel here</ContextMenuItem>
                  <ContextMenuItem onSelect={() => onMoveCategoryBy(category.id, -1)}>Move up</ContextMenuItem>
                  <ContextMenuItem onSelect={() => onMoveCategoryBy(category.id, 1)}>Move down</ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuItem onSelect={() => onDeleteCategory(category)} className="text-destructive focus:text-destructive">Delete category</ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            ) : header}
            {visible.map(ch => renderRow(ch, list, category.id))}
            {!isCollapsed && list.length === 0 && canManage && dragging?.kind === 'channel' && (
              <p className="px-3 py-1.5 text-[11px] text-muted-foreground">Drop a channel here</p>
            )}
          </div>
        );
      })}
    </div>
  );
};

export default ChannelTree;
