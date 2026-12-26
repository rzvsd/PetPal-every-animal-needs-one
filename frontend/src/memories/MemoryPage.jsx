import React, { useState } from 'react';
import { ChevronRight, ImagePlus, Volume2, VolumeX } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { fmt } from '../ui/kit';
import { Photo, Route, useAddress, useFile, useFormat } from './parts';

function Video({ item, playing, reduced }) {
  const { t } = useApp();
  const [sound, setSound] = useState(false);
  const file = useFile(item);
  const src = useAddress(file?.blob);
  const still = useAddress(file?.still);
  const Icon = sound ? Volume2 : VolumeX;
  if (!playing || !src) return still && <img src={still} alt={t('memories.videoAlt')} className="mm-picture" />;
  // Private clips have no captions; they start without sound.
  return <><video src={src} poster={still} className="mm-picture" autoPlay={!reduced} controls={reduced} muted={!sound} loop playsInline aria-label={t('memories.videoAlt')} />
    <button type="button" className="mm-sound" aria-label={t(sound ? 'memories.soundOff' : 'memories.soundOn')} onClick={() => setSound(!sound)}><Icon size={22} aria-hidden="true" /></button></>;
}

function Picture({ item }) {
  const { t } = useApp();
  const file = useFile(item);
  return file && <Photo blob={file.blob} alt={t('memories.photoAlt')} className="mm-picture" />;
}

// A photo wider than the screen is shown whole, on a soft copy of itself.
function Slide({ item, playing, reduced }) {
  const [wide, setWide] = useState(false);
  return <div className={`mm-slide ${wide ? 'is-wide' : ''}`}>
    <Photo blob={item.thumb} className="mm-behind" aria-hidden="true" onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => setWide(naturalWidth > naturalHeight * 0.9)} />
    {item.video && !item.small ? <Video item={item} playing={playing} reduced={reduced} /> : <Picture item={item} />}
  </div>;
}

function Pictures({ photos, current, reduced }) {
  const { t } = useApp();
  const [slide, setSlide] = useState(0);
  const place = fmt(t('memories.place'), { n: Math.min(slide + 1, photos.length), total: photos.length });
  // A list of photos that scrolls sideways has to be reachable by keyboard.
  return <>
    <div className="mm-reel" role="group" aria-label={place} tabIndex={photos.length > 1 ? 0 : undefined}
      onScroll={event => setSlide(Math.round(event.currentTarget.scrollLeft / event.currentTarget.clientWidth))}>
      {photos.map((item, i) => (Math.abs(i - slide) < 2 ? <Slide key={item.id} item={item} playing={current && i === slide} reduced={reduced} />
        : <div key={item.id} className="mm-slide" />))}
    </div>
    {photos.length > 1 && <span className="mm-place" aria-hidden="true">{place}</span>}
  </>;
}

// One memory fills the screen. Only the pages next to the one on screen load
// their pictures, so years of memories open as fast as a week.
export function MemoryPage({ memory, isNew, near, current, reduced, onOpen, onAdd, onFull }) {
  const { t } = useApp();
  const format = useFormat();
  const pictures = memory.photos.length > 0;
  return <article className={`mm-memory ${isNew ? 'is-new' : ''}`} data-testid="memory">
    {pictures ? near && <Pictures photos={memory.photos} current={current} reduced={reduced} />
      : <div className="mm-dusk"><Route path={memory.path} label={t('memories.routeAlt')} /></div>}
    <div className="mm-caption">
      <button type="button" className="mm-open" onClick={() => onOpen(memory)}>
        {format.date(memory) && <span className="mm-date">{format.date(memory)}</span>}
        <span className="mm-title">{format.title(memory)}</span>
        <span className="mm-facts">{format.facts(memory)}</span>
        <span className="mm-more">{t('memories.more')}<ChevronRight size={18} aria-hidden="true" /></span>
        {pictures && memory.path && <Route path={memory.path} className="is-mini" stroke={9} />}
      </button>
      {onAdd && <button type="button" className="mm-pill" onClick={() => onAdd(memory.id)}><ImagePlus size={19} aria-hidden="true" />{t('memories.addToWalk')}</button>}
      {memory.photos.some(photo => photo.small) && <button type="button" className="mm-pill" onClick={onFull}><ImagePlus size={19} aria-hidden="true" />{t('memories.getFull')}</button>}
    </div>
  </article>;
}

const SHOWN = 9;
export function WalksPage({ walks, onOpen }) {
  const format = useFormat();
  const [newest, oldest] = [walks[0], walks[walks.length - 1]];
  return <article className="mm-memory" data-testid="walks">
    <div className="mm-dusk"><div className="mm-walks">{walks.slice(0, SHOWN).map(walk => <button type="button" key={walk.id} onClick={() => onOpen(walk)}
      aria-label={format.list([format.date(walk), format.facts(walk)])}><Route path={walk.path} stroke={9} /><span>{format.day(walk.startedAt)}</span></button>)}</div></div>
    <div className="mm-caption">
      <span className="mm-date">{[...new Set([format.day(oldest.startedAt), format.day(newest.startedAt)])].join(' – ')}</span>
      <span className="mm-title">{format.count('walks', walks.length)}</span>
      <span className="mm-facts">{format.kilometres(walks.reduce((sum, walk) => sum + (walk.distance || 0), 0))}</span>
    </div>
  </article>;
}
