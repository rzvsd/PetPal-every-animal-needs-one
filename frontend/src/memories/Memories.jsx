import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Camera, ChevronDown, ChevronUp, GalleryVertical } from 'lucide-react';
import { useApp } from '../context/AppContext';
import DialogLayer from '../components/DialogLayer';
import { useReducedPetMotion } from '../components/Motion';
import { useBackHandler } from '../navigation/backNavigation';
import { prepareImageForUpload } from '../services/imageUpload';
import { Avatar, fmt } from '../ui/kit';
import { deleteMemory, listMemories } from './memoryStore';
import { drawRoute } from './walkTracker';
import { addPhoto, dismissNotice, endWalk, getWalkState, openLocationSettings, startWalk, subscribe } from './walkEngine';
import { walkWords } from './words';
import './memories.css';

const EMPTY_PICTURE = `${process.env.PUBLIC_URL}/film/burst-match-c.jpg`;
// A late or double tap never does the button's next job.
const TAP_GUARD_MS = 700;

const Paw = () => <svg width="42" height="42" viewBox="0 0 40 40" fill="currentColor" aria-hidden="true">
  <ellipse cx="8" cy="18" rx="3.7" ry="5" transform="rotate(-24 8 18)" /><ellipse cx="15.5" cy="10" rx="3.9" ry="5.5" transform="rotate(-7 15.5 10)" />
  <ellipse cx="24.5" cy="10" rx="3.9" ry="5.5" transform="rotate(7 24.5 10)" /><ellipse cx="32" cy="18" rx="3.7" ry="5" transform="rotate(24 32 18)" />
  <path d="M20 18C15.5 18 9.5 25 9.5 30C9.5 33.8 12.5 35.5 15.5 35C17.3 34.7 18.4 34.2 20 34.2S22.7 34.7 24.5 35C27.5 35.5 30.5 33.8 30.5 30C30.5 25 24.5 18 20 18z" />
</svg>;

// Photos are kept as files; this gives one an address while it is on screen.
function Photo({ blob, alt, className }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    const url = URL.createObjectURL(blob);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return src && <img src={src} alt={alt} className={className} />;
}

function Route({ path, className = '', stroke = 5, live = false, label }) {
  const drawing = useMemo(() => drawRoute(path), [path]);
  if (!drawing) return null;
  return <svg className={`mm-route ${className}`} viewBox="0 0 300 240" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <path d={drawing.d} strokeWidth={stroke} />
    <circle cx={drawing.start[0]} cy={drawing.start[1]} r={stroke * 1.6} className="is-start" />
    {live && <circle cx={drawing.end[0]} cy={drawing.end[1]} r={stroke * 1.2} className="is-here" />}
  </svg>;
}

function useFormat() {
  const { t, lang } = useApp();
  return useMemo(() => {
    const locale = lang === 'ro' ? 'ro-RO' : 'en-GB';
    const date = options => new Intl.DateTimeFormat(locale, options);
    const day = date({ weekday: 'long' });
    const full = date({ weekday: 'long', day: 'numeric', month: 'long' });
    const km = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return {
      title: at => fmt(t('memories.walkTitle'), { day: day.format(at) }),
      date: at => full.format(at),
      figures: (ms, metres) => [fmt(t('memories.minutes'), { n: Math.max(1, Math.round(ms / 60000)) }),
        metres !== null && fmt(t('memories.kilometres'), { n: km.format(metres / 1000) })].filter(Boolean).join(' · '),
    };
  }, [t, lang]);
}

function Memory({ memory, isNew, onOpen }) {
  const { t } = useApp();
  const format = useFormat();
  const [first] = memory.photos;
  return <article className={`mm-memory ${isNew ? 'is-new' : ''}`} data-testid="memory">
    {first ? <Photo blob={first} alt={t('memories.photoAlt')} className="mm-picture" />
      : <div className="mm-dusk"><Route path={memory.path} label={t('memories.routeAlt')} /></div>}
    <button type="button" className="mm-caption" onClick={() => onOpen(memory)}>
      <span className="mm-date">{format.date(memory.startedAt)}</span>
      <span className="mm-title">{format.title(memory.startedAt)}</span>
      <span className="mm-facts">{format.figures(memory.endedAt - memory.startedAt, memory.distance)}</span>
      <span className="mm-more">{t('memories.more')}</span>
      {first && <Route path={memory.path} className="is-mini" stroke={9} />}
    </button>
  </article>;
}

function Walking({ walk }) {
  const { t } = useApp();
  const format = useFormat();
  const [, refresh] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => refresh(count => count + 1), 10000);
    return () => clearInterval(timer);
  }, []);
  const off = walk.location === 'off';
  const elapsed = Math.max(0, Date.now() - walk.startedAt);
  const facts = !off && !walk.found ? t('memories.looking')
    : elapsed < 60000 && walk.distance < 50 ? t('memories.justStarted') : format.figures(elapsed, off ? null : walk.distance);
  const last = walk.photos[walk.photos.length - 1];
  return <section className="mm-walk" data-testid="walking">
    {last && <Photo blob={last} alt="" className="mm-picture" />}
    <div className="mm-walk-shade" />
    <p className="mm-out">{walk.animalName ? fmt(t('memories.outWith'), { name: walk.animalName }) : t('memories.out')}</p>
    {!off && <Route path={walk.path} className="is-live" live />}
    <div className="mm-say">
      <p className="mm-figures">{facts}</p>
      <h1>{walk.home ? t('memories.home') : t('memories.pocket')}</h1>
      <p>{off ? t('memories.noLocation') : walk.home ? t('memories.homeHow') : t('memories.endsItself')}</p>
      {off && <button type="button" className="mm-link" onClick={openLocationSettings}>{t('memories.turnOn')}</button>}
    </div>
  </section>;
}

const ENDED = { home: 'endedHome', still: 'endedStill', button: 'endedButton', closed: 'endedClosed' };

function MemorySheet({ memory, onDelete }) {
  const { t } = useApp();
  const format = useFormat();
  const [sure, setSure] = useState(false);
  const { check } = memory;
  const seconds = ms => fmt(t('memories.seconds'), { n: Math.round(ms / 1000) });
  return <div className="mm-sheet">
    <h2>{format.title(memory.startedAt)}</h2>
    <p>{t('memories.private')}</p>
    {memory.photos.length > 1 && <div className="mm-strip" role="group" aria-label={t('memories.photos')}>
      {memory.photos.map((photo, i) => <Photo key={i} blob={photo} alt={t('memories.photoAlt')} />)}</div>}
    <h3>{t('memories.check')}</h3>
    <dl data-testid="walk-check">
      <div><dt>{t('memories.checkEnded')}</dt><dd>{t(`memories.${ENDED[check.endedBy]}`)}</dd></div>
      <div><dt>{t('memories.checkStart')}</dt><dd>{check.startDelayMs === null ? t('memories.checkNone')
        : fmt(t('memories.checkStartValue'), { s: Math.round(check.startDelayMs / 1000), m: Math.round(check.startAccuracy) })}</dd></div>
      <div><dt>{t('memories.checkFixes')}</dt><dd>{check.fixes}</dd></div>
      <div><dt>{t('memories.checkGap')}</dt><dd>{seconds(check.longestGapMs)}</dd></div>
    </dl>
    <button type="button" className="mm-delete" onClick={() => (sure ? onDelete() : setSure(true))}>{t(sure ? 'memories.removeSure' : 'memories.remove')}</button>
  </div>;
}

export default function Memories({ owner, onLeave }) {
  const { t, myAnimals, selectedAnimalId } = useApp();
  const reduced = useReducedPetMotion();
  const { walk, notice } = useSyncExternalStore(subscribe, getWalkState);
  const [memories, setMemories] = useState(null);
  const [chosen, setChosen] = useState(null);
  const [opened, setOpened] = useState(null);
  const [toast, setToast] = useState('');
  const [page, setPage] = useState(0);
  const feed = useRef(null);
  const camera = useRef(null);
  const lockedUntil = useRef(0);
  const animal = myAnimals.find(item => item.id === (chosen || selectedAnimalId)) || myAnimals[0] || null;
  const walking = Boolean(walk);

  const load = useCallback(() => listMemories(owner).then(setMemories, () => { setMemories([]); setToast(t('memories.loadFailed')); }), [owner, t]);
  // A walk that has just ended is a new memory.
  useEffect(() => { load(); }, [load, notice?.key]);

  useEffect(() => {
    if (!notice) return;
    lockedUntil.current = Date.now() + TAP_GUARD_MS;
    setToast(t(`memories.${notice.kind}`));
    if (notice.animalId) setChosen(notice.animalId);
  }, [notice, t]);
  // Once the new memory is in the list, it is the one on screen.
  useEffect(() => { if (getWalkState().notice?.kind === 'saved') feed.current?.scrollTo({ top: 0 }); }, [memories]);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(''), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  // From the home screen Back returns to the doors. During a walk it only puts
  // the app away, as the phone's own Back does, and the walk goes on.
  useBackHandler(!walking, onLeave, 1);

  const shown = (memories || []).filter(memory => !animal || !memory.animalId || memory.animalId === animal.id);
  const atEnd = page >= shown.length - 1;

  const press = () => {
    if (Date.now() < lockedUntil.current) return;
    lockedUntil.current = Date.now() + TAP_GUARD_MS;
    if (walking) { camera.current.click(); return; }
    dismissNotice();
    setToast('');
    startWalk({ owner, animal, words: walkWords(t, animal?.name) });
  };

  const takePhoto = async event => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    try {
      await addPhoto(await prepareImageForUpload(file, 1600));
      setToast(t('memories.photoSaved'));
    } catch (error) {
      console.warn('Photo not saved', error?.message);
      setToast(t('memories.photoFailed'));
    }
  };

  const remove = async () => {
    const { id } = opened;
    setOpened(null);
    dismissNotice();
    try { await deleteMemory(id); setToast(t('memories.removed')); }
    catch { setToast(t('errors.generic')); }
    load();
  };

  const turn = () => feed.current?.scrollTo({ top: atEnd ? 0 : (page + 1) * feed.current.clientHeight, behavior: reduced ? 'auto' : 'smooth' });

  return <main className="mm" data-testid="memories">
    <div className="mm-home" inert={walking}>
      <div className="mm-feed" ref={feed} role="region" aria-label={t('memories.feed')} tabIndex={0}
        onScroll={event => setPage(Math.round(event.currentTarget.scrollTop / event.currentTarget.clientHeight))}>
        {shown.map(memory => <Memory key={memory.id} memory={memory} isNew={memory.id === notice?.id} onOpen={setOpened} />)}
        {memories && !shown.length && <article className="mm-memory">
          <img key={animal?.id} src={animal?.photoUrls?.[0] || EMPTY_PICTURE} alt="" className="mm-picture"
            onError={event => { if (!event.currentTarget.src.endsWith(EMPTY_PICTURE)) event.currentTarget.src = EMPTY_PICTURE; }} />
          <div className="mm-caption"><span className="mm-title">{animal ? fmt(t('memories.hello'), { name: animal.name }) : t('memories.helloAnyone')}</span>
            <span className="mm-facts">{t('memories.empty')}</span></div>
        </article>}
      </div>
      <div className="mm-top">
        <div className="mm-animals" role="group" aria-label={t('memories.animals')}>{myAnimals.map(item => <button type="button" key={item.id}
          aria-pressed={item.id === animal?.id} aria-label={item.name} onClick={() => { setChosen(item.id); setPage(0); feed.current?.scrollTo({ top: 0 }); }}>
          <Avatar src={item.photoUrls?.[0]} name={item.name} species={item.species} size={48} className="is-round" />
          {item.id === animal?.id && <span>{item.name}</span>}</button>)}</div>
        <button type="button" className="mm-leave" onClick={onLeave} aria-label={t('memories.leave')}><GalleryVertical size={26} aria-hidden="true" /></button>
      </div>
    </div>
    {walking && <Walking walk={walk} />}
    <div className="mm-dock">
      {!walking && shown.length > 1 && <button type="button" className="mm-side is-left" onClick={turn}>
        {t(atEnd ? 'memories.newest' : 'memories.older')}{atEnd ? <ChevronUp size={18} aria-hidden="true" /> : <ChevronDown size={18} aria-hidden="true" />}</button>}
      <button type="button" className="mm-one" data-testid="one-button" onClick={press}>
        <b>{walking ? <Camera size={38} aria-hidden="true" /> : <Paw />}</b>
        <span>{t(walking ? 'memories.photo' : 'memories.walk')}</span></button>
      {walking && <button type="button" className="mm-side is-right" data-testid="end-walk" onClick={() => endWalk()}>{t('memories.endNow')}</button>}
    </div>
    <input ref={camera} type="file" accept="image/*" capture="environment" hidden data-testid="walk-camera" onChange={takePhoto} />
    <p className={`mm-toast ${toast ? 'is-on' : ''}`} role="status">{toast}</p>
    <DialogLayer open={Boolean(opened)} onClose={() => setOpened(null)} sheet draggable label={t('memories.more')}>
      {opened && <MemorySheet memory={opened} onDelete={remove} />}
    </DialogLayer>
  </main>;
}
