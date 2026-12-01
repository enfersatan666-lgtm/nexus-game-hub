import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic } from 'lucide-react';
import type { MicTest } from '@/lib/webrtc';
import { MicMeter } from './MicMeter';
import { VideoQualitySettings } from './VideoQualitySettings';
import { createMicTest, voiceSession } from './voiceSession';
import { useVoiceSession } from './useVoiceSession';
import { classifyMediaError, MIC_MESSAGES } from '@/lib/webrtc';

const liveLevel = () => voiceSession.getLocalLevel();

const selectCls = 'w-full h-8 rounded-md bg-nexus-raised border border-border text-xs text-foreground px-2 focus:outline-none focus:border-primary/60';

/** Device selection + mic level meter / "Test mic". */
export const VoiceSettings: React.FC = () => {
  const s = useVoiceSession();
  const testRef = useRef<MicTest | null>(null);
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);

  const stopTest = useCallback(() => { testRef.current?.stop(); setTesting(false); }, []);
  useEffect(() => () => { testRef.current?.stop(); }, []);
  // once the call mic is live it provides the level; drop the stand-alone test
  useEffect(() => { if (s.micStatus === 'ready' && testRef.current?.active) stopTest(); }, [s.micStatus, stopTest]);

  const toggleTest = async () => {
    if (testing) { stopTest(); return; }
    setTestError(null);
    try {
      testRef.current ??= createMicTest();
      await testRef.current.start(s.inputDeviceId);
      setTesting(true);
      void voiceSession.refreshDevices();
    } catch (err) {
      const k = classifyMediaError(err);
      setTestError(MIC_MESSAGES[k === 'overconstrained' || k === 'cancelled' ? 'error' : k]);
    }
  };

  const micLive = s.micStatus === 'ready';
  const testLevel = useCallback(() => testRef.current?.getLevel() ?? 0, []);
  const getLevel = micLive ? liveLevel : testing ? testLevel : null;

  return (
    <section aria-label="Voice settings" className="border-t border-border bg-nexus-raised/40 px-4 py-3 grid gap-3 sm:grid-cols-2 flex-shrink-0 max-h-[50vh] overflow-y-auto">
      <label className="grid gap-1 text-[11px] text-muted-foreground">
        <span className="nexus-tag">Input device</span>
        <select
          className={selectCls}
          value={s.inputDeviceId}
          onChange={e => voiceSession.setInputDevice(e.target.value)}
        >
          <option value="">System default</option>
          {s.inputs.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
        </select>
      </label>

      <label className="grid gap-1 text-[11px] text-muted-foreground">
        <span className="nexus-tag">Output device</span>
        <select
          className={selectCls}
          value={s.outputDeviceId}
          disabled={!s.canSetOutput}
          onChange={e => voiceSession.setOutputDevice(e.target.value)}
        >
          <option value="">System default</option>
          {s.outputs.map(d => <option key={d.id} value={d.id}>{d.label}</option>)}
        </select>
        {!s.canSetOutput && <span>Choosing an output device is not supported on this system.</span>}
      </label>

      <div className="sm:col-span-2 grid gap-1.5">
        <div className="flex items-center gap-2">
          <span className="nexus-tag">Mic level</span>
          {!micLive && (
            <button
              type="button"
              onClick={toggleTest}
              className="ml-auto flex items-center gap-1.5 h-7 px-2.5 rounded-md border border-border bg-nexus-raised text-xs text-foreground hover:border-primary/50 hover:text-primary transition-colors nexus-press"
            >
              <Mic className="w-3.5 h-3.5" />{testing ? 'Stop test' : 'Test mic'}
            </button>
          )}
        </div>
        <MicMeter getLevel={getLevel} />
        <p className="text-[11px] text-muted-foreground" role={testError ? 'alert' : undefined}>
          {testError ?? (micLive ? 'Speak to see your level. This is what others receive when you are unmuted.' : testing ? 'Speak to test your microphone.' : 'Run a quick test to check your microphone.')}
        </p>
      </div>

      <VideoQualitySettings />
    </section>
  );
};
