import React, { useState } from 'react';
import { CalendarDays, ImagePlus, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { fmt } from '../ui/kit';
import { dayOf } from './filing';
import { Photo, useFormat } from './parts';

const ENDED = { home: 'endedHome', still: 'endedStill', button: 'endedButton', closed: 'endedClosed' };
const NOTE_MAX = 80;

// Asks for a day with the phone's own calendar.
export function DayField({ label, day, onPick }) {
  const pick = ({ target: { value } }) => { if (value >= '1990' && value <= dayOf(Date.now())) onPick(value); };
  return <label className="mm-row"><CalendarDays size={21} aria-hidden="true" /><span>{label}</span>
    <input type="date" defaultValue={day} min="1990-01-01" max={dayOf(Date.now())} onChange={pick} /></label>;
}

function WalkCheck({ check }) {
  const { t } = useApp();
  return <details><summary>{t('memories.check')}</summary>
    <dl data-testid="walk-check">
      <div><dt>{t('memories.checkEnded')}</dt><dd>{t(`memories.${ENDED[check.endedBy]}`)}</dd></div>
      <div><dt>{t('memories.checkStart')}</dt><dd>{check.startDelayMs === null ? t('memories.checkNone')
        : fmt(t('memories.checkStartValue'), { s: Math.round(check.startDelayMs / 1000), m: Math.round(check.startAccuracy) })}</dd></div>
      <div><dt>{t('memories.checkFixes')}</dt><dd>{check.fixes}</dd></div>
      <div><dt>{t('memories.checkGap')}</dt><dd>{fmt(t('memories.seconds'), { n: Math.round(check.longestGapMs / 1000) })}</dd></div>
    </dl></details>;
}

export function MemorySheet({ memory, onAdd, onDay, onNote, onRemovePhoto, onDelete }) {
  const { t } = useApp();
  const format = useFormat();
  const [chosen, setChosen] = useState(null);
  const day = memory.startedAt ? dayOf(memory.startedAt) : '';
  return <div className="mm-sheet">
    <h2>{format.title(memory)}</h2>
    <p>{format.list([memory.note && memory.startedAt > 0 && format.day(memory.startedAt), format.facts(memory)])}</p>
    {memory.photos.some(photo => photo.arrived) && <p>{t('memories.arrived')}</p>}
    {memory.photos.length > 1 && <div className="mm-strip" role="group" aria-label={t('memories.choosePhoto')}>
      {memory.photos.map((photo, i) => <button type="button" key={photo.id} aria-pressed={photo.id === chosen} onClick={() => setChosen(photo.id === chosen ? null : photo.id)}
        aria-label={fmt(t('memories.place'), { n: i + 1, total: memory.photos.length })}><Photo blob={photo.thumb} loading="lazy" /></button>)}</div>}
    {chosen && <button type="button" className="mm-row is-danger" onClick={() => onRemovePhoto(chosen)}><Trash2 size={21} aria-hidden="true" /><span>{t('memories.removePhoto')}</span></button>}
    <button type="button" className="mm-row" onClick={onAdd}><ImagePlus size={21} aria-hidden="true" /><span>{t('memories.addHere')}</span></button>
    <input type="text" className="mm-note" defaultValue={memory.note || ''} maxLength={NOTE_MAX} placeholder={t('memories.note')} aria-label={t('memories.note')}
      enterKeyHint="done" onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
      onChange={event => onNote(event.target.value.trim())} />
    {memory.kind === 'moment' && <DayField label={t(day ? 'memories.changeDay' : 'memories.chooseDay')} day={day} onPick={onDay} />}
    <button type="button" className="mm-row is-danger" onClick={onDelete}><Trash2 size={21} aria-hidden="true" /><span>{t('memories.remove')}</span></button>
    <p className="mm-kept">{t('memories.private')}</p>
    {memory.check && <WalkCheck check={memory.check} />}
  </div>;
}

// The only question in Memories, and only for photos that have lost their date.
// They are already saved, so closing this is an answer too.
export function WhichDay({ photos, onDay, onClose }) {
  const { t } = useApp();
  return <div className="mm-sheet">
    <h2>{t('memories.whichDay')}</h2>
    <p>{t('memories.whichDayWhy')}</p>
    <div className="mm-strip">{photos.map(photo => <Photo key={photo.id} blob={photo.thumb} />)}</div>
    <button type="button" className="mm-row" onClick={() => onDay(dayOf(Date.now()))}><CalendarDays size={21} aria-hidden="true" /><span>{t('memories.today')}</span></button>
    <DayField label={t('memories.anotherDay')} onPick={onDay} />
    <button type="button" className="mm-row" onClick={onClose}><span>{t('memories.dontKnow')}</span></button>
  </div>;
}
