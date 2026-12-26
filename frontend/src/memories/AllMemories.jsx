import React, { useEffect, useRef, useState } from 'react';
import { Play, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useBackHandler } from '../navigation/backNavigation';
import { monthsOf } from './timeline';
import { Photo, Route, useFormat } from './parts';

// Every memory as a small picture under its month: the way to find last July.
export default function AllMemories({ memories, animalName, from, onPick, onClose }) {
  const { t } = useApp();
  const format = useFormat();
  const [walksOf, setWalksOf] = useState(null);
  const close = useRef(null);
  const start = useRef(null);
  useBackHandler(true, onClose, 2);
  useEffect(() => {
    close.current.focus({ preventScroll: true });
    start.current?.scrollIntoView({ block: 'center' });
  }, []);

  const tile = memory => {
    const [first] = memory.photos;
    return <button type="button" key={memory.id} ref={memory.id === from ? start : undefined} onClick={() => onPick(memory)} className={first ? '' : 'is-walk'}
      aria-label={format.list([format.date(memory), format.title(memory), format.facts(memory)])}>
      {first ? <Photo blob={first.thumb} loading="lazy" /> : <Route path={memory.path} stroke={9} />}
      {memory.startedAt > 0 && <b>{format.shortDay(memory.startedAt)}</b>}
      {first?.video && <Play size={16} fill="currentColor" aria-hidden="true" />}
    </button>;
  };

  return <section className="mm-all" aria-label={t('memories.all')} data-testid="all-memories">
    <header><h1>{animalName || t('memories.title')}</h1>
      <button type="button" ref={close} onClick={onClose} aria-label={t('memories.closeAll')}><X size={26} aria-hidden="true" /></button></header>
    {monthsOf(memories).map(({ key, startedAt, memories: pictures, walks }) => <section key={key}>
      <h2>{startedAt ? format.month(startedAt) : t('memories.noDay')}</h2>
      <div className="mm-tiles">{pictures.map(tile)}
        {/* Daily walks would push the photos apart, so a month of them is one tile until it is tapped. */}
        {walks.length > 1 && walksOf !== key ? <button type="button" className="is-walk" onClick={() => setWalksOf(key)}>
          <Route path={walks[0].path} stroke={9} /><b>{format.count('walks', walks.length)}</b></button> : walks.map(tile)}</div>
    </section>)}
  </section>;
}
