import React, { useEffect, useState } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface CategoryNameDialogProps {
  open: boolean;
  mode: 'create' | 'rename';
  initialName?: string;
  onSubmit: (name: string) => Promise<unknown> | void;
  onClose: () => void;
}

export const CategoryNameDialog: React.FC<CategoryNameDialogProps> = ({ open, mode, initialName = '', onSubmit, onClose }) => {
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) setName(initialName); }, [open, initialName]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim();
    if (!clean) return;
    setBusy(true);
    try { await onSubmit(clean); onClose(); } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={o => { if (!o) onClose(); }}>
      <DialogContent className="nexus-hairline bg-popover/95 backdrop-blur-xl border-border rounded-2xl max-w-sm shadow-[0_0_60px_-12px_hsl(var(--primary)/0.25)]">
        <DialogHeader>
          <DialogTitle className="font-display text-foreground text-lg font-bold">
            {mode === 'create' ? 'Create category' : 'Rename category'}
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="category-name" className="nexus-tag">Category name</Label>
            <Input id="category-name" value={name} onChange={e => setName(e.target.value)} maxLength={40} autoFocus placeholder="New category" className="nexus-input h-10" />
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" className="flex-1" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={!name.trim() || busy} className="flex-1 nexus-gradient text-primary-foreground font-semibold hover:nexus-glow nexus-press border-0 hover:opacity-100">
              {busy ? 'Saving...' : mode === 'create' ? 'Create category' : 'Save'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};

interface DeleteCategoryDialogProps {
  name: string | null;
  onConfirm: () => void;
  onClose: () => void;
}

export const DeleteCategoryDialog: React.FC<DeleteCategoryDialogProps> = ({ name, onConfirm, onClose }) => (
  <AlertDialog open={name !== null} onOpenChange={o => { if (!o) onClose(); }}>
    <AlertDialogContent className="nexus-hairline bg-popover/95 border-border rounded-2xl">
      <AlertDialogHeader>
        <AlertDialogTitle>Delete category “{name}”?</AlertDialogTitle>
        <AlertDialogDescription>The channels inside are kept and move to the top of the list, without a category.</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <AlertDialogAction onClick={onConfirm} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Delete category</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
);
