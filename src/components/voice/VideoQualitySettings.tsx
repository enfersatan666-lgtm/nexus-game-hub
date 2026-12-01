import React, { useEffect, useState } from 'react';
import { Lock, Sparkles } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useEntitlements } from '@/hooks/useEntitlements';
import { TIER_LABEL } from '@/lib/entitlements';
import {
  bitrateKbps, CAMERA_PRESETS, clampPreset, formatOutboundStats, presetAllowed, SCREEN_PRESETS,
  type OutboundVideoStats, type QualityPreset, type VideoSource,
} from '@/lib/webrtc/videoQuality';
import { useVoiceSession } from './useVoiceSession';
import { voiceSession } from './voiceSession';
import { useVideoQuality, videoQualityStore } from './videoQualityStore';

const STATS_REFRESH_MS = 2000;

const chip = (selected: boolean, locked: boolean) =>
  `relative flex items-center gap-1.5 h-7 px-2.5 rounded-md border text-xs transition-colors ${
    selected ? 'border-primary/70 bg-primary/10 text-primary'
      : locked ? 'border-border bg-nexus-raised/50 text-muted-foreground/70 cursor-not-allowed'
        : 'border-border bg-nexus-raised text-foreground hover:border-primary/50 hover:text-primary nexus-press'
  }`;

const PresetGroup: React.FC<{
  label: string; source: VideoSource; presets: readonly QualityPreset[]; selectedId: string;
  limits: ReturnType<typeof useEntitlements>['limits']; onSelect: (id: string) => void; onLocked: () => void;
}> = ({ label, source, presets, selectedId, limits, onSelect, onLocked }) => (
  <div className="grid gap-1.5" role="radiogroup" aria-label={label}>
    <span className="nexus-tag">{label}</span>
    <div className="flex flex-wrap gap-1.5">
      {presets.map(p => {
        const locked = !presetAllowed(p, limits);
        const selected = p.id === selectedId;
        const tooltip = locked ? `Upgrade to unlock ${p.label}` : source === 'screen' && p.fps === 15 ? 'Low bandwidth' : undefined;
        return (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-disabled={locked || undefined}
            title={tooltip}
            onClick={() => (locked ? onLocked() : onSelect(p.id))}
            className={chip(selected, locked)}
          >
            {p.label}
            {locked && (
              <span className="flex items-center gap-0.5 text-[9px] uppercase tracking-wider text-primary/80">
                <Lock className="w-2.5 h-2.5" />{p.minTier === 'pro' ? 'Nexus Pro' : 'Nexus Plus'}
              </span>
            )}
          </button>
        );
      })}
    </div>
  </div>
);

const OutgoingStats: React.FC = () => {
  const s = useVoiceSession();
  const [line, setLine] = useState('No outgoing video.');
  const sending = s.cameraOn || s.screenOn;

  // Only polls while this component (= the settings panel) is mounted.
  useEffect(() => {
    if (!sending) { setLine('No outgoing video.'); return; }
    let alive = true;
    let prev: OutboundVideoStats | null = null;
    const tick = async () => {
      const cur = await voiceSession.getOutgoingVideoStats();
      if (!alive) return;
      const text = formatOutboundStats(cur, cur ? bitrateKbps(prev, cur) : null);
      setLine(cur && cur.peers > 1 ? `${text} (per peer, ${cur.peers} peers)` : text);
      prev = cur;
    };
    void tick();
    const id = setInterval(() => void tick(), STATS_REFRESH_MS);
    return () => { alive = false; clearInterval(id); };
  }, [sending]);

  return <p className="text-[11px] text-muted-foreground font-mono" aria-live="off">Outgoing: {line}</p>;
};

/** Camera / screen share quality (clamped to the tier), content hint, outgoing stats and the upgrade dialog. */
export const VideoQualitySettings: React.FC = () => {
  const { tier, limits } = useEntitlements();
  const q = useVideoQuality();
  const [upgradeOpen, setUpgradeOpen] = useState(false);

  // keep the shared store (and the live call) in step with the account's tier
  useEffect(() => { videoQualityStore.setTier(tier); }, [tier]);

  const cameraId = clampPreset('camera', q.cameraId, limits).id;
  const screenId = clampPreset('screen', q.screenId, limits).id;
  const open = () => setUpgradeOpen(true);

  return (
    <div className="sm:col-span-2 grid gap-3 border-t border-border pt-3">
      <div className="flex items-center gap-2">
        <span className="nexus-tag">Video quality</span>
        <span className="nexus-tag !text-primary">{TIER_LABEL[tier]} · up to {limits.maxHeight}p {limits.maxFps} fps</span>
        <button
          type="button"
          onClick={open}
          className="ml-auto flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-primary/50 bg-primary/10 text-xs text-primary hover:bg-primary/20 transition-colors nexus-press"
        >
          <Sparkles className="w-3.5 h-3.5" />Upgrade
        </button>
      </div>

      <PresetGroup label="Camera quality" source="camera" presets={CAMERA_PRESETS} selectedId={cameraId}
        limits={limits} onSelect={videoQualityStore.setCamera} onLocked={open} />
      <PresetGroup label="Screen share quality" source="screen" presets={SCREEN_PRESETS} selectedId={screenId}
        limits={limits} onSelect={videoQualityStore.setScreen} onLocked={open} />

      <div className="grid gap-1.5" role="radiogroup" aria-label="Screen share content">
        <span className="nexus-tag">Screen share content</span>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" role="radio" aria-checked={q.screenHint === 'motion'} onClick={() => videoQualityStore.setScreenHint('motion')}
            title="Smoother video and games: keeps the frame rate, may lower sharpness" className={chip(q.screenHint === 'motion', false)}>
            Video / game (smooth)
          </button>
          <button type="button" role="radio" aria-checked={q.screenHint === 'detail'} onClick={() => videoQualityStore.setScreenHint('detail')}
            title="Sharper text and slides: keeps the resolution, may lower the frame rate" className={chip(q.screenHint === 'detail', false)}>
            Text / slides (sharp)
          </button>
        </div>
      </div>

      <OutgoingStats />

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
