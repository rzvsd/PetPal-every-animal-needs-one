import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppContext';
import { fmt } from '../ui/kit';
import { fileOf } from './memoryStore';
import { drawRoute } from './walkTracker';

export const Paw = ({ size }) => <svg width={size * 1.1} height={size * 1.1} viewBox="0 0 40 40" fill="currentColor" aria-hidden="true">
  <ellipse cx="8" cy="18" rx="3.7" ry="5" transform="rotate(-24 8 18)" /><ellipse cx="15.5" cy="10" rx="3.9" ry="5.5" transform="rotate(-7 15.5 10)" />
  <ellipse cx="24.5" cy="10" rx="3.9" ry="5.5" transform="rotate(7 24.5 10)" /><ellipse cx="32" cy="18" rx="3.7" ry="5" transform="rotate(24 32 18)" />
  <path d="M20 18C15.5 18 9.5 25 9.5 30C9.5 33.8 12.5 35.5 15.5 35C17.3 34.7 18.4 34.2 20 34.2S22.7 34.7 24.5 35C27.5 35.5 30.5 33.8 30.5 30C30.5 25 24.5 18 20 18z" />
</svg>;

// Photos are kept as files; this gives one an address while it is on screen.
export function useAddress(blob) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    if (!blob) return undefined;
    const url = URL.createObjectURL(blob);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [blob]);
  return src;
}
// The full photo or video, read from the phone when it is needed.
export function useFile(photo) {
  const [file, setFile] = useState(null);
  useEffect(() => {
    let current = true;
    fileOf(photo).then(found => { if (current && found) setFile(found); }, error => console.warn('Photo not read', error?.message));
    return () => { current = false; };
  }, [photo]);
  return file;
}
export function Photo({ blob, alt = '', ...props }) {
  const src = useAddress(blob);
  return src && <img src={src} alt={alt} {...props} />;
}

export function Route({ path, className = '', stroke = 5, live = false, label }) {
  const drawing = useMemo(() => drawRoute(path), [path]);
  if (!drawing) return null;
  return <svg className={`mm-route ${className}`} viewBox="0 0 300 240" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
    <path d={drawing.d} strokeWidth={stroke} />
    <circle cx={drawing.start[0]} cy={drawing.start[1]} r={stroke * 1.6} className="is-start" />
    {live && <circle cx={drawing.end[0]} cy={drawing.end[1]} r={stroke * 1.2} className="is-here" />}
  </svg>;
}

export function useFormat() {
  const { t, lang } = useApp();
  return useMemo(() => {
    const locale = lang === 'ro' ? 'ro-RO' : 'en-GB';
    const date = options => at => new Intl.DateTimeFormat(locale, options).format(at);
    const weekday = date({ weekday: 'long' });
    const dayMonth = date({ day: 'numeric', month: 'long' });
    const thisYear = at => new Date(at).getFullYear() === new Date().getFullYear();
    const day = at => (thisYear(at) ? dayMonth(at) : date({ day: 'numeric', month: 'long', year: 'numeric' })(at));
    const number = new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    const plural = new Intl.PluralRules(locale);
    const count = (what, n) => fmt(t(`memories.${what}.${plural.select(n)}`), { n });
    const kilometres = metres => fmt(t('memories.kilometres'), { n: number.format(metres / 1000) });
    const walked = (ms, metres) => [fmt(t('memories.minutes'), { n: Math.max(1, Math.round(ms / 60000)) }), metres !== null && kilometres(metres)];
    const pictures = photos => {
      const videos = photos.filter(photo => photo.video).length;
      return [photos.length > videos && count('photos', photos.length - videos), videos > 0 && count('videos', videos)].filter(Boolean);
    };
    const list = parts => parts.filter(Boolean).join(' · ');
    return {
      weekday, day, count, kilometres, list,
      month: date({ month: 'long', year: 'numeric' }),
      shortDay: date({ day: 'numeric', month: 'short' }),
      yearsAgo: n => (n === 1 ? t('memories.yearAgo') : new Intl.RelativeTimeFormat(locale).format(-n, 'year')),
      walked: (ms, metres) => list(walked(ms, metres)),
      // A walk is named by its weekday, a day of photos by its date, unless it has words.
      date: memory => (!memory.startedAt ? '' : memory.kind === 'walk' || memory.note ? `${weekday(memory.startedAt)}, ${day(memory.startedAt)}` : weekday(memory.startedAt)),
      title: memory => memory.note || (!memory.startedAt ? t('memories.noDay')
        : memory.kind === 'walk' ? fmt(t('memories.walkTitle'), { day: weekday(memory.startedAt) }) : day(memory.startedAt)),
      facts: memory => list([...(memory.kind === 'walk' ? walked(memory.endedAt - memory.startedAt, memory.distance) : []), ...pictures(memory.photos)]),
      pictures: photos => pictures(photos).join(', '),
    };
  }, [t, lang]);
}

// The phone's own date or choice window, behind a row that reads like the others.
export function FieldRow({ icon: Icon, label, value, children }) {
  return <label className="mm-row"><Icon size={21} aria-hidden="true" /><span>{label}</span>{value && <b>{value}</b>}{children}</label>;
}
