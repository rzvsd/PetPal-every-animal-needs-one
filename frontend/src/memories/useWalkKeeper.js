import { useEffect, useRef } from 'react';
import { MEMORIES_ENABLED } from '../navigation/environments';
import { endWalk, getWalkState, restoreWalk } from './walkEngine';
import { walkWords } from './words';

// Picks a walk up again after the app was closed, and ends it on sign-out.
export function useWalkKeeper({ owner, t, onFound }) {
  const found = useRef(onFound);
  found.current = onFound;
  const words = useRef(t);
  words.current = t;
  useEffect(() => {
    if (!MEMORIES_ENABLED || !owner) return undefined;
    let current = true;
    restoreWalk({ owner, wordsFor: name => walkWords(words.current, name), isCurrent: () => current })
      .then(something => { if (something && current) found.current(); });
    return () => { current = false; if (getWalkState().walk) endWalk(); };
  }, [owner]);
}
