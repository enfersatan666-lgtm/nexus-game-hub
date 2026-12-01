import React, { useEffect, useId, useRef, useState } from 'react';
import { Lock, Sparkles } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useEntitlements } from '@/hooks/useEntitlements';
import { TIER_LABEL } from '@/lib/entitlements';
import {
  CAMERA_CHOICES, CAMERA_HELP, SCREEN_CHOICES, SCREEN_HELP, selectedCameraChoice, selectedScreenChoice,
  strugglingMessage, ultraPreset, type ChoiceId, type QualityChoice,
} from '@/lib/webrtc/simpleQuality';
import { bitrateKbps, formatOutboundStats, type OutboundVideoStats } from '@/lib/webrtc/videoQuality';
import { useVoiceSession } from './useVoiceSession';
import { voiceSession } from './voiceSession';
import { useVideoQuality, videoQualityStore } from './videoQualityStore';

const STATS_REFRESH_MS = 2000;
const FOCUS = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';

/** Outgoing stats line + quality limitation, polled only while the settings panel is mounted and we are sending. */
function useOutgoingStats(): { line: string; limitation: string | undefined } {
  const s = useVoiceSession();
  const [state, setState] = useState<{ line: string; limitation: string | undefined }>({ line: 'No outgoing video.', limitation: undefined });
  const sending = s.cameraOn || s.screenOn;

  useEffect(() => {
    if (!sending) { setState({ line: 'No outgoing video.', limitation: undefined }); return; }
    let alive = true;
    let prev: OutboundVideoStats | null = null;
    const tick = async () => {
      const cur = await voiceSession.getOutgoingVideoStats();
      if (!alive) return;
      const text = formatOutboundStats(cur, cur ? bitrateKbps(prev, cur) : null);
      setState({ line: cur && cur.peers > 1 ? `${text} (per peer, ${cur.peers} peers)` : text, limitation: cur?.limitation });
      prev = cur;
    };
    void tick();
    const id = setInterval(() => void tick(), STATS_REFRESH_MS);
    return () => { alive = false; clearInterval(id); };
  }, [sending]);

  return state;
}

/** One segmented control (radiogroup, roving tabindex, arrow keys) plus a locked "Ultra" option. */
const QualityControl: React.FC<{
  label: string; choices: readonly QualityChoice[]; selected: ChoiceId; help: string;
  ultraLocked: boolean; onSelect: (c: QualityChoice) => void; onLocked: () => void;
}> = ({ label, choices, selected, help, ultraLocked, onSelect, onLocked }) => {
  const labelId = useId();
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const focusIdx = Math.max(0, choices.findIndex(c => c.id === selected));

  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const idx = (focusIdx + step + choices.length) % choices.length;
    onSelect(choices[idx]);
    refs.current[idx]?.focus();
  };

  return (
    <div className="grid gap-1.5">
      <span className="nexus-tag" id={labelId}>{label}</span>
      <div className="flex flex-col sm:flex-row gap-2">
        <div role="radiogroup" aria-labelledby={labelId} onKeyDown={onKeyDown}
          style={{ gridTemplateColumns: `repeat(${choices.length}, minmax(0, 1fr))` }}
          className="grid gap-1 flex-1 p-1 rounded-lg border border-border bg-nexus-raised/50">
          {choices.map((c, i) => {
            const on = c.id === selected;
            return (
              <button
                key={c.id}
                ref={el => { refs.current[i] = el; }}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={i === focusIdx ? 0 : -1}
                onClick={() => onSelect(c)}
                className={`min-h-11 px-2 rounded-md border text-xs sm:text-sm transition-colors ${FOCUS} ${
                  on ? 'border-primary/70 bg-primary/10 text-primary' : 'border-transparent text-foreground hover:text-primary nexus-press'}`}
              >
                {c.label}
              </button>
            );
          })}
        </div>
        {ultraLocked && <button
          type="button"
          aria-disabled="true"
          onClick={onLocked}
          className={`min-h-11 px-3 rounded-lg border border-dashed border-border bg-nexus-raised/50 text-xs sm:text-sm text-muted-foreground/80 flex items-center justify-center gap-1.5 hover:border-primary/50 transition-colors ${FOCUS}`}
        >
          Ultra
          <span className="flex items-center gap-0.5 text-[10px] uppercase tracking-wider text-primary/80">
            <Lock className="w-2.5 h-2.5" />Nexus Plus
          </span>
        </button>}
      </div>
      <p className="text-[11px] text-muted-foreground">{help}</p>
    </div>
  );
};

/** Camera / screen share quality in plain words (clamped to the tier by the existing presets), with technical details tucked away. */
export const VideoQualitySettings: React.FC = () => {
  const { tier, limits } = useEntitlements();
  const q = useVideoQuality();
  const stats = useOutgoingStats();
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  // keep the shared store (and the live call) in step with the account's tier
  useEffect(() => { videoQualityStore.setTier(tier); }, [tier]);

  const camSel = selectedCameraChoice(q.cameraId, limits);
  const scrSel = selectedScreenChoice(q.screenId, q.screenHint, limits);
  const camUltra = ultraPreset('camera', limits);
  const scrUltra = ultraPreset('screen', limits);
  const open = () => setUpgradeOpen(true);
  const struggling = strugglingMessage(stats.limitation);

  const camChoices: readonly QualityChoice[] = camUltra
    ? [...CAMERA_CHOICES, { id: 'ultra', label: 'Ultra', presetId: camUltra.id }] : CAMERA_CHOICES;
  const scrChoices: readonly QualityChoice[] = scrUltra
    ? [...SCREEN_CHOICES, { id: 'ultra', label: 'Ultra', presetId: scrUltra.id, hint: q.screenHint }] : SCREEN_CHOICES;

  return (
    <div className="sm:col-span-2 grid gap-4 border-t border-border pt-3">
      <div className="flex items-center gap-2">
        <span className="nexus-tag">Video quality</span>
        <button
          type="button"
          onClick={open}
          className={`ml-auto flex items-center gap-1.5 min-h-11 px-3 rounded-md border border-primary/50 bg-primary/10 text-xs text-primary hover:bg-primary/20 transition-colors nexus-press ${FOCUS}`}
        >
          <Sparkles className="w-3.5 h-3.5" />Upgrade
        </button>
      </div>

      <QualityControl label="Camera" choices={camChoices} selected={camSel}
        help={CAMERA_HELP[camSel]} ultraLocked={!camUltra}
        onSelect={c => videoQualityStore.setCamera(c.presetId)} onLocked={open} />
      <QualityControl label="Screen share" choices={scrChoices} selected={scrSel}
        help={SCREEN_HELP[scrSel]} ultraLocked={!scrUltra}
        onSelect={c => { videoQualityStore.setScreen(c.presetId); if (c.hint) videoQualityStore.setScreenHint(c.hint); }} onLocked={open} />

      {struggling && <p className="text-xs text-amber-400" role="status">{struggling}</p>}

      <details className="group rounded-lg border border-border bg-nexus-raised/30">
        <summary className={`min-h-11 px-3 flex items-center cursor-pointer text-xs text-muted-foreground hover:text-primary ${FOCUS}`}>
          Advanced
        </summary>
        <div className="grid gap-1.5 px-3 pb-3">
          <p className="text-[11px] text-muted-foreground">Your plan: {TIER_LABEL[tier]} · up to {limits.maxHeight}p {limits.maxFps} fps</p>
          <p className="text-[11px] text-muted-foreground font-mono" aria-live="off">Outgoing: {stats.line}</p>
        </div>
      </details>

      <Dialog open={upgradeOpen} onOpenChange={setUpgradeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Upgrade</DialogTitle>
            <DialogDescription>
              Coming soon — Nexus Plus (5 €/month) and Nexus Pro (10 €/month) will unlock higher video quality, animated avatars, bigger uploads and more emojis.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <button
              type="button"
              onClick={() => setUpgradeOpen(false)}
              className="h-8 px-3 rounded-lg border border-border bg-nexus-raised text-xs text-foreground hover:border-primary/50 hover:text-primary transition-colors nexus-press"
            >
              Close
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
