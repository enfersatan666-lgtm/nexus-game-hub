import { useEffect, useRef, useState } from 'react';

export type ConnectionPhase = 'online' | 'offline' | 'reconnecting' | 'back';

const RECONNECTING_MS = 1200;
const BACK_ONLINE_MS = 2500;

const readOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine);

/** navigator.onLine + online/offline events. `phase` adds the short "reconnecting" / "back online" transitions. */
export function useOnlineStatus(): { online: boolean; phase: ConnectionPhase } {
  const [online, setOnline] = useState(readOnline);
  const [phase, setPhase] = useState<ConnectionPhase>(readOnline() ? 'online' : 'offline');
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => {
    const clear = () => { timers.current.forEach(clearTimeout); timers.current = []; };
    const goOffline = () => { clear(); setOnline(false); setPhase('offline'); };
    const goOnline = () => {
      clear();
      setOnline(true);
      setPhase('reconnecting');
      timers.current.push(setTimeout(() => {
        setPhase('back');
        timers.current.push(setTimeout(() => setPhase('online'), BACK_ONLINE_MS));
      }, RECONNECTING_MS));
    };
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
      clear();
    };
  }, []);

  return { online, phase };
}
