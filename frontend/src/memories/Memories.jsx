import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Camera, ImagePlus, LayoutGrid, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import DialogLayer from '../components/DialogLayer';
import { useReducedPetMotion } from '../components/Motion';
import { useBackHandler } from '../navigation/backNavigation';
import { Avatar, fmt } from '../ui/kit';
import AllMemories from './AllMemories';
import { filePhotos, movePhotos, removeMemory, removePhoto, replaceMemory, undoBoth } from './filing';
import { prepareMedia } from './media';
import { applyChanges, listMemories, tidy } from './memoryStore';
import { restoreCopy, saveToGallery } from './safeCopy';
import { MemoryPage, WalksPage } from './MemoryPage';
import { MemorySheet, WhichDay } from './MemorySheet';
import { Paw, Photo, Route, useFormat } from './parts';
import { pagesOf, pageWith, yearsAgo } from './timeline';
import { addPhoto, dismissNotice, endWalk, getWalkState, openLocationSettings, startWalk, subscribe } from './walkEngine';
import { walkWords } from './words';
import './memories.css';

const EMPTY_PICTURE = `${process.env.PUBLIC_URL}/film/burst-match-c.jpg`;
// A late or double tap never does the button's next job.
const TAP_GUARD_MS = 700;
const TOAST_MS = 3500;
const UNDO_MS = 8000;
// In the first minute the walk can still be called off; see WORTH_SAVING_MS.
const CANCEL_MS = 60000;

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
    : elapsed < 60000 && walk.distance < 50 ? t('memories.justStarted') : format.walked(elapsed, off ? null : walk.distance);
  const last = walk.photos[walk.photos.length - 1];
  return <section className="mm-walk" data-testid="walking">
    {last && <Photo blob={last.blob} className="mm-picture" />}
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

function EndWalk({ walk }) {
  const { t } = useApp();
  const [early, setEarly] = useState(() => Date.now() - walk.startedAt < CANCEL_MS);
  useEffect(() => {
    if (!early) return undefined;
    const timer = setTimeout(() => setEarly(false), walk.startedAt + CANCEL_MS - Date.now());
    return () => clearTimeout(timer);
  }, [early, walk.startedAt]);
  return <button type="button" className="mm-side is-right is-word" data-testid="end-walk" onClick={() => endWalk()}>{t(early && !walk.photos.length ? 'memories.cancel' : 'memories.endNow')}</button>;
}

export default function Memories({ owner, onLeave }) {
  const { t, myAnimals, selectedAnimalId } = useApp();
  const format = useFormat();
  const reduced = useReducedPetMotion();
  const { walk, notice } = useSyncExternalStore(subscribe, getWalkState);
  const [memories, setMemories] = useState(null);
  const [chosen, setChosen] = useState(null);
  const [opened, setOpened] = useState(null);
  const [undated, setUndated] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const [toast, setToast] = useState(null);
  const [adding, setAdding] = useState(null);
  const [page, setPage] = useState(0);
  const [goTo, setGoTo] = useState(null);
  const feed = useRef(null);
  const camera = useRef(null);
  const gallery = useRef(null);
  const addInto = useRef(null);
  const note = useRef(null);
  const lockedUntil = useRef(0);
  const animal = myAnimals.find(item => item.id === (chosen || selectedAnimalId)) || myAnimals[0] || null;
  const walking = Boolean(walk);
  // Both ways to add are always there. The big one is what this animal does most.
  const walksMost = animal?.species === 'DOG';

  const say = useCallback((text, undo) => setToast({ text, undo }), []);
  const load = useCallback(() => restoreCopy(owner).catch(error => console.warn('Memories not brought back', error?.message)).then(() => listMemories(owner)).then(setMemories, () => { setMemories([]); say(t('memories.loadFailed')); }), [owner, t, say]);
  useEffect(() => { tidy().catch(error => console.warn('Memories not tidied', error?.message)); }, []);
  // A walk that has just ended is a new memory.
  useEffect(() => { load(); }, [load, notice?.key]);

  useEffect(() => {
    if (!notice) return;
    lockedUntil.current = Date.now() + TAP_GUARD_MS;
    say(t(`memories.${notice.kind}`));
    if (notice.animalId) setChosen(notice.animalId);
    if (notice.id) setGoTo(notice.id);
  }, [notice, t, say]);
  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), toast.undo ? UNDO_MS : TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  // From the home screen Back returns to the doors. During a walk it only puts
  // the app away, as the phone's own Back does, and the walk goes on. While
  // pictures are being added it waits for them.
  useBackHandler(!walking, () => { if (!adding) onLeave(); }, 1);

  const shown = useMemo(() => (memories || []).filter(memory => !animal || !memory.animalId || memory.animalId === animal.id), [memories, animal]);
  const pages = useMemo(() => pagesOf(shown), [shown]);
  const ago = useMemo(() => yearsAgo(shown, Date.now()), [shown]);

  // Once a memory that was asked for is in the list, it is the one on screen.
  useEffect(() => {
    const index = goTo ? pageWith(pages, goTo) : -1;
    if (index < 0) return;
    feed.current.scrollTo({ top: index * feed.current.clientHeight });
    setPage(index);
    setGoTo(null);
  }, [goTo, pages]);

  const guarded = act => value => {
    if (Date.now() < lockedUntil.current) return;
    lockedUntil.current = Date.now() + TAP_GUARD_MS;
    dismissNotice();
    setToast(null);
    act(value);
  };
  const takePicture = guarded(() => camera.current.click());
  const walkOut = guarded(() => startWalk({ owner, animal, words: walkWords(t, animal?.name) }));
  const pickPhotos = guarded(into => { addInto.current = into; gallery.current.click(); });

  // Says what was changed, and offers to take it back.
  const sayChanged = (text, undo) => say(text, async () => {
    try { await applyChanges(undo); say(t('memories.undone')); }
    catch { say(t('errors.generic')); }
    load();
  });
  const change = async (changes, text, { undo = changes.undo, show } = {}) => {
    try {
      await applyChanges(changes);
      sayChanged(text, undo);
      if (show) setGoTo(show);
    } catch (error) {
      console.warn('Memory not changed', error?.message);
      say(t('memories.notSaved'));
    }
    await load();
  };

  const addPictures = async event => {
    const files = [...event.target.files];
    event.target.value = '';
    if (!files.length) return;
    const into = addInto.current;
    const photos = [];
    const failed = { TOO_LONG: 0, OTHER: 0 };
    try {
      for (let i = 0; i < files.length; i += 1) {
        setAdding({ done: i + 1, total: files.length });
        // One at a time: a phone cannot hold twenty full photos open at once.
        try { photos.push(await prepareMedia(files[i])); }
        catch (error) {
          console.warn('Not added', error?.message);
          failed[error?.code === 'TOO_LONG' ? 'TOO_LONG' : 'OTHER'] += 1;
        }
      }
      // Read again: a walk may have ended while the pictures were being prepared.
      const filed = filePhotos({ photos, into, memories: await listMemories(owner), owner, animal });
      const text = [
        filed.added.length > 0 && fmt(t(animal ? 'memories.addedFor' : 'memories.added'), { name: animal?.name, what: format.pictures(filed.added) }),
        filed.whole > 0 && fmt(t('memories.whole'), { n: filed.whole }),
        photos.length > filed.added.length + filed.whole && fmt(t('memories.alreadyHere'), { n: photos.length - filed.added.length - filed.whole }),
        failed.TOO_LONG > 0 && fmt(t('memories.tooLong'), { n: failed.TOO_LONG }),
        failed.OTHER > 0 && fmt(t('memories.unreadable'), { n: failed.OTHER }),
      ].filter(Boolean).join(' ');
      if (!filed.put.length) { say(text); return; }
      await applyChanges(filed);
      await load();
      setGoTo(filed.put.reduce((a, b) => (b.startedAt > a.startedAt ? b : a)).id);
      const lost = into ? [] : filed.added.filter(photo => photo.at === null);
      // With a question to answer, the message waits for the answer.
      if (lost.length) setUndated({ photos: lost, filed, text });
      else sayChanged(text, filed.undo);
    } catch (error) {
      console.warn('Pictures not added', error?.message);
      say(t('memories.notSaved'));
    } finally {
      setAdding(null);
    }
  };

  const takePhoto = async event => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    // The walk may end meanwhile; everything waits until the photo is in it.
    setAdding({ done: 1, total: 1 });
    const inGallery = await saveToGallery(file);
    try {
      await addPhoto({ ...await prepareMedia(file), at: Date.now(), arrived: false });
      say(t(inGallery ? 'memories.photoSavedTwice' : 'memories.photoSaved'));
    } catch (error) {
      console.warn('Photo not saved', error?.message);
      say(t('memories.photoFailed'));
    } finally {
      setAdding(null);
    }
  };

  const open = memory => { note.current = memory.note || ''; setOpened(memory); };
  // What is in the sheet now, with words that were typed but not saved yet.
  const inSheet = () => (note.current === (opened.note || '') ? opened : { ...opened, note: note.current });
  const closeSheet = () => {
    const now = inSheet();
    setOpened(null);
    if (now !== opened) change(replaceMemory(opened, now), t('memories.saved'));
  };
  const fromSheet = (changes, text, options) => { setOpened(null); dismissNotice(); change(changes, text, options); };
  const move = (memory, ids, day) => {
    const changes = movePhotos({ memory, ids, day, memories, owner, animal: memory.animalId && { id: memory.animalId, name: memory.animalName } });
    return { changes, text: fmt(t('memories.moved'), { to: format.day(new Date(`${day}T12:00`)) }), show: changes.put[changes.put.length - 1].id };
  };
  const giveTo = (other, ids) => {
    const memory = inSheet();
    const changes = memory.kind === 'walk' && !ids ? replaceMemory(opened, { ...memory, animalId: other.id, animalName: other.name })
      : movePhotos({ memory, ids: ids || memory.photos.map(photo => photo.id), memories, owner, animal: other });
    fromSheet(changes, fmt(t('memories.moved'), { to: other.name }));
  };

  // The photos without a day were saved together; an answer moves them, and the
  // ones left out of it are asked about next.
  const answerDay = async (day, ids) => {
    if (Date.now() < lockedUntil.current) return;
    lockedUntil.current = Date.now() + TAP_GUARD_MS;
    const { photos, filed, text } = undated;
    const rest = photos.filter(photo => !ids.includes(photo.id));
    const moved = move(memories.find(memory => memory.photos.some(photo => photo.id === ids[0])), ids, day);
    const undo = undoBoth(filed, moved.changes);
    setUndated(rest.length ? { photos: rest, text, filed: { ...filed, put: [...filed.put, ...moved.changes.put], undo } } : null);
    await change(moved.changes, [text, moved.text].join(' '), { undo, show: moved.show });
  };
  const leaveUndated = () => { setUndated(null); sayChanged(undated.text, undated.filed.undo); };

  const photosButton = { label: t('memories.addPhotos'), icon: ImagePlus, press: () => pickPhotos(null), id: 'add-photos' };
  const walkButton = { label: t('memories.walk'), icon: Paw, press: walkOut, id: 'start-walk' };
  const [big, small] = walksMost ? [walkButton, photosButton] : [photosButton, walkButton];
  const main = walking ? { label: t('memories.photo'), icon: Camera, press: takePicture, id: 'take-photo' } : big;
  const quiet = walking || showAll || Boolean(adding);

  return <main className="mm" data-testid="memories">
    <div className="mm-home" inert={quiet}>
      <div className="mm-feed" ref={feed} role="region" aria-label={t('memories.feed')} tabIndex={0}
        onScroll={event => setPage(Math.round(event.currentTarget.scrollTop / event.currentTarget.clientHeight))}>
        {pages.map((item, i) => (item.walks ? <WalksPage key={item.id} walks={item.walks} onOpen={open} />
          : <MemoryPage key={item.id} memory={item.memory} isNew={item.id === notice?.id} near={Math.abs(i - page) < 2} current={i === page && !quiet && !opened} reduced={reduced}
            onOpen={open} onFull={() => pickPhotos(null)} onAdd={i === 0 && item.memory.kind === 'walk' && !item.memory.photos.length ? pickPhotos : null} />))}
        {!memories && <p className="mm-opening">{t('memories.opening')}</p>}
        {memories && !shown.length && <article className="mm-memory">
          <img key={animal?.id} src={animal?.photoUrls?.[0] || EMPTY_PICTURE} alt="" className="mm-picture"
            onError={event => { if (!event.currentTarget.src.endsWith(EMPTY_PICTURE)) event.currentTarget.src = EMPTY_PICTURE; }} />
          <div className="mm-caption"><span className="mm-title">{animal ? fmt(t('memories.hello'), { name: animal.name }) : t('memories.helloAnyone')}</span>
            <span className="mm-facts">{t(walksMost ? 'memories.emptyWalks' : 'memories.empty')}</span>
            <span className="mm-only">{t('memories.onlyHere')}</span></div>
        </article>}
      </div>
      <div className="mm-top">
        <div className="mm-animals" role="group" aria-label={t('memories.animals')}>{myAnimals.map(item => <button type="button" key={item.id}
          aria-pressed={item.id === animal?.id} onClick={() => { setChosen(item.id); setPage(0); feed.current?.scrollTo({ top: 0 }); }}>
          <Avatar src={item.photoUrls?.[0]} species={item.species} size={48} className="is-round" />
          <span>{item.name}</span></button>)}</div>
        <button type="button" className="mm-leave" onClick={onLeave} aria-label={t('memories.leave')}><X size={26} aria-hidden="true" /></button>
      </div>
      {/* It shares its place with the messages, which go first. */}
      {ago && !toast && !adding && page === 0 && pages[0].id !== ago.memory.id && <button type="button" className="mm-ago" data-testid="years-ago" onClick={() => setGoTo(ago.memory.id)}>
        <Photo blob={ago.memory.photos[0].thumb} /><span>{format.yearsAgo(ago.years)}</span></button>}
    </div>
    {walking && <Walking walk={walk} />}
    <div className="mm-dock" inert={showAll || Boolean(adding)}>
      {!walking && shown.length > 1 && <button type="button" className="mm-side is-left" data-testid="show-all" onClick={() => setShowAll(true)}><b><LayoutGrid size={24} aria-hidden="true" /></b><span>{t('memories.showAll')}</span></button>}
      <button type="button" className="mm-one" data-testid={main.id} onClick={main.press}><b><main.icon size={38} aria-hidden="true" /></b><span>{main.label}</span></button>
      {walking ? <EndWalk key={walk.id} walk={walk} />
        : <button type="button" className="mm-side is-right" data-testid={small.id} onClick={small.press}><b><small.icon size={24} aria-hidden="true" /></b><span>{small.label}</span></button>}
    </div>
    {showAll && <AllMemories memories={shown} animalName={animal?.name} from={pages[page]?.id} onClose={() => setShowAll(false)}
      onPick={memory => { setShowAll(false); if (pages[pageWith(pages, memory.id)].walks) open(memory); setGoTo(memory.id); }} />}
    <input ref={camera} type="file" accept="image/*" capture="environment" hidden data-testid="walk-camera" onChange={takePhoto} />
    <input ref={gallery} type="file" accept="image/*,video/*" multiple hidden data-testid="gallery" onChange={addPictures} />
    <div className={`mm-toast ${toast || adding ? 'is-on' : ''}`}><p role="status">{adding ? fmt(t('memories.adding'), adding) : toast?.text}</p>
      {!adding && toast?.undo && <button type="button" onClick={toast.undo}>{t('memories.undo')}</button>}</div>
    <DialogLayer open={Boolean(opened)} onClose={closeSheet} sheet draggable label={t('memories.more')}>
      {opened && <MemorySheet memory={opened} animals={myAnimals} onNote={text => { note.current = text; }}
        onAdd={() => { closeSheet(); pickPhotos(opened.id); }}
        onDay={day => { const { changes, text, show } = move(inSheet(), opened.photos.map(photo => photo.id), day); fromSheet(changes, text, { show }); }}
        onRemovePhoto={id => fromSheet(removePhoto(inSheet(), id), t('memories.removed'))}
        onAnimal={giveTo} onDelete={() => fromSheet(removeMemory(opened), t('memories.removed'))} />}
    </DialogLayer>
    <DialogLayer open={Boolean(undated)} onClose={leaveUndated} sheet draggable label={t('memories.whichDay')}>
      {undated && <WhichDay photos={undated.photos} onDay={answerDay} onClose={leaveUndated} />}
    </DialogLayer>
  </main>;
}
