import React, { useState } from 'react';
import { CalendarDays, ImagePlus, PawPrint, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { fmt } from '../ui/kit';
import { dayOf } from './filing';
import { FieldRow, Photo, useFormat } from './parts';

const ENDED = { home: 'endedHome', still: 'endedStill', button: 'endedButton', closed: 'endedClosed' };
const NOTE_MAX = 80;

function DayField({ label, day, onPick }) {
  const format = useFormat();
  const today = dayOf(Date.now());
  const pick = ({ target: { value } }) => { if (value >= '1990' && value <= today) onPick(value); };
  return <FieldRow icon={CalendarDays} label={label} value={day && format.day(new Date(`${day}T12:00`))}>
    <input type="date" defaultValue={day} min="1990-01-01" max={today} onChange={pick} /></FieldRow>;
}

function AnimalField({ label, value, animals, onPick }) {
  return <FieldRow icon={PawPrint} label={label} value={value}>
    <select value="" onChange={event => onPick(animals.find(animal => animal.id === event.target.value))}>
      <option value="" disabled hidden>{value}</option>
      {animals.map(animal => <option key={animal.id} value={animal.id}>{animal.name}</option>)}</select></FieldRow>;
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

export function MemorySheet({ memory, animals, onAdd, onDay, onNote, onRemovePhoto, onAnimal, onDelete }) {
  const { t } = useApp();
  const format = useFormat();
  const [chosen, setChosen] = useState(null);
  const day = memory.startedAt ? dayOf(memory.startedAt) : '';
  const others = animals.filter(animal => animal.id !== memory.animalId);
  // A day needs a photo; a walk is a memory without one too.
  const removable = memory.photos.length > (memory.kind === 'walk' ? 0 : 1);
  return <div className="mm-sheet">
    <h2>{format.title(memory)}</h2>
    <p>{format.list([memory.note && memory.startedAt > 0 && format.day(memory.startedAt), format.facts(memory)])}</p>
    {memory.photos.some(photo => photo.arrived) && <p>{t('memories.arrived')}</p>}
    {removable && <><p>{t('memories.choosePhoto')}</p>
      <div className="mm-strip" role="group" aria-label={t('memories.choosePhoto')}>
        {memory.photos.map((photo, i) => <button type="button" key={photo.id} aria-pressed={photo.id === chosen} onClick={() => setChosen(photo.id === chosen ? null : photo.id)}
          aria-label={fmt(t('memories.place'), { n: i + 1, total: memory.photos.length })}><Photo blob={photo.thumb} loading="lazy" /></button>)}</div></>}
    {chosen && <>
      <button type="button" className="mm-row is-danger" onClick={() => onRemovePhoto(chosen)}><Trash2 size={21} aria-hidden="true" /><span>{t('memories.removePhoto')}</span></button>
      {others.length > 0 && <AnimalField label={t('memories.photoOfOther')} animals={others} onPick={animal => onAnimal(animal, [chosen])} />}
    </>}
    {!chosen && <>
      <button type="button" className="mm-row" onClick={onAdd}><ImagePlus size={21} aria-hidden="true" /><span>{t('memories.addHere')}</span></button>
      <input type="text" className="mm-note" defaultValue={memory.note || ''} maxLength={NOTE_MAX} placeholder={t('memories.note')} aria-label={t('memories.note')}
        enterKeyHint="done" onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }}
        onChange={event => onNote(event.target.value.trim())} />
      {memory.kind === 'moment' && <DayField label={t('memories.date')} day={day} onPick={onDay} />}
      {others.length > 0 && <AnimalField label={t('memories.animal')} value={memory.animalName} animals={others} onPick={animal => onAnimal(animal, null)} />}
      <button type="button" className="mm-row is-danger" onClick={onDelete}><Trash2 size={21} aria-hidden="true" /><span>{t('memories.remove')}</span></button>
      <p className="mm-kept">{t('memories.private')}</p>
      {memory.check && <WalkCheck check={memory.check} />}
    </>}
  </div>;
}

// The only question in Memories, and only for photos that have lost their date.
// They are already saved, so closing this is an answer too.
export function WhichDay({ photos, onDay, onClose }) {
  const { t } = useApp();
  const [later, setLater] = useState([]);
  const ids = photos.map(photo => photo.id);
  const kept = ids.filter(id => !later.includes(id));
  // With every photo left for later, they are the next question.
  const now = kept.length ? kept : ids;
  const answer = day => onDay(day, now);
  return <div className="mm-sheet">
    <h2>{t('memories.whichDay')}</h2>
    <p>{t('memories.whichDayWhy')}{photos.length > 1 && ` ${t('memories.whichDayLater')}`}</p>
    <div className="mm-strip">{photos.map((photo, i) => (photos.length > 1 ? <button type="button" key={photo.id} className="is-kept" aria-pressed={now.includes(photo.id)}
      aria-label={fmt(t('memories.place'), { n: i + 1, total: photos.length })} onClick={() => setLater(later.includes(photo.id) ? later.filter(id => id !== photo.id) : [...later, photo.id])}><Photo blob={photo.thumb} /></button>
      : <Photo key={photo.id} blob={photo.thumb} />))}</div>
    <button type="button" className="mm-row" onClick={() => answer(dayOf(Date.now()))}><CalendarDays size={21} aria-hidden="true" /><span>{t('memories.today')}</span></button>
    <DayField key={ids.join()} label={t('memories.anotherDay')} onPick={answer} />
    <button type="button" className="mm-row" onClick={onClose}><span>{t('memories.dontKnow')}</span></button>
  </div>;
}
