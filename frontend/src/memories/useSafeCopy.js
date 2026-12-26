import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';
import { MEMORIES_ENABLED } from '../navigation/environments';
import { onStored } from './memoryStore';
import { keepCopy } from './safeCopy';

const SOON_MS = 3000;

// Keeps the small copy up to date: shortly after every change, or right away
// when the app is put down before that.
export function useSafeCopy(owner) {
  useEffect(() => {
    if (!MEMORIES_ENABLED || !owner || !Capacitor.isNativePlatform()) return undefined;
    let timer = null;
    const copy = () => {
      clearTimeout(timer);
      timer = null;
      keepCopy(owner).catch(error => console.warn('Memories not copied', error?.message));
    };
    const soon = () => { clearTimeout(timer); timer = setTimeout(copy, SOON_MS); };
    const onHidden = () => { if (timer && document.visibilityState === 'hidden') copy(); };
    const stop = onStored(soon);
    document.addEventListener('visibilitychange', onHidden);
    soon();
    return () => { clearTimeout(timer); stop(); document.removeEventListener('visibilitychange', onHidden); };
  }, [owner]);
}
