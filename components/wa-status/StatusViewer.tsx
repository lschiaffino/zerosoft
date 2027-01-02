'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'next-intl';
import Avatar from '@/components/groups/wa/Avatar';
import { STATUS_SLIDE_MS, type StatusPerson } from '@/lib/wa-statuses-core';

/**
 * El visor de estados a pantalla completa, como el de WhatsApp Web: una barra por estado arriba que se llena mientras
 * se ve, quién y cuándo, anterior y siguiente (también con las flechas), pausa (también con la barra espaciadora) y
 * cerrar (también con Esc). Al terminar los estados de una persona sigue con la próxima de la fila; después de la
 * última, se cierra.
 */
export default function StatusViewer({
  queue,
  start,
  mine,
  time,
  onSeen,
  onClose,
}: {
  queue: StatusPerson[];
  start: { person: number; item: number };
  mine: boolean;
  time: (iso: string) => string;
  onSeen: (id: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations('inboxWa.stories');
  const [pos, setPos] = useState(start);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const [failed, setFailed] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const person = queue[pos.person];
  const item = person?.items[pos.item];

  const next = useCallback(() => {
    setPos((p) => {
      const cur = queue[p.person];
      if (cur && p.item < cur.items.length - 1) return { person: p.person, item: p.item + 1 };
      if (p.person < queue.length - 1) {
        const np = queue[p.person + 1];
        const unseen = np.items.findIndex((it) => !it.viewed);
        return { person: p.person + 1, item: unseen < 0 ? 0 : unseen };
      }
      return { person: -1, item: -1 };
    });
  }, [queue]);
  const prev = useCallback(() => {
    setPos((p) => {
      if (p.item > 0) return { person: p.person, item: p.item - 1 };
      if (p.person > 0) return { person: p.person - 1, item: queue[p.person - 1].items.length - 1 };
      return { person: p.person, item: 0 };
    });
  }, [queue]);

  // Después del último estado de la fila: se cierra.
  useEffect(() => {
    if (pos.person < 0) onClose();
  }, [pos, onClose]);

  // Cada estado que se muestra queda visto (los propios no).
  useEffect(() => {
    setProgress(0);
    setFailed(false);
    if (item && !mine) onSeen(item.id);
  }, [item, mine, onSeen]);

  // Texto y fotos: se llenan en STATUS_SLIDE_MS (en pausa no avanza). Los videos avanzan con su reproducción.
  const isVideo = item?.kind === 'video' && !!item.mediaUrl && !failed;
  useEffect(() => {
    if (!item || paused || isVideo) return;
    let last = performance.now();
    let acc = 0;
    let raf = 0;
    const tick = (now: number) => {
      acc += now - last;
      last = now;
      const p = Math.min(1, acc / STATUS_SLIDE_MS);
      setProgress((cur) => Math.max(cur, p));
      if (p >= 1) {
        next();
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [item, paused, isVideo, next]);
  useEffect(() => {
    const v = video.current;
    if (!v) return;
    if (paused) v.pause();
    else void v.play().catch(() => null);
  }, [paused, item]);

  // Teclado: Esc cierra, flechas pasan, espacio pausa. Antes que los atajos de la app (captura).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') next();
      else if (e.key === 'ArrowLeft') prev();
      else if (e.key === ' ' && !(e.target instanceof HTMLButtonElement)) setPaused((p) => !p);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [next, prev, onClose]);

  // Sin scroll detrás y con el foco adentro.
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    root.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  if (!person || !item) return null;
  const name = mine ? t('mine') : person.name || t('unknown');
  const atStart = pos.person === 0 && pos.item === 0;
  return createPortal(
    <div
      ref={root}
      className="ws-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={t('viewerLabel', { name })}
      tabIndex={-1}
      data-testid="wa-status-viewer"
      data-person={pos.person}
      data-index={pos.item}
      data-kind={item.kind}
    >
      <div className="ws-viewer-frame">
        <div className="ws-viewer-bars" aria-hidden="true">
          {person.items.map((it, i) => (
            <span key={it.id} className="ws-viewer-bar">
              <span className="ws-viewer-fill" style={{ transform: `scaleX(${i < pos.item ? 1 : i === pos.item ? progress : 0})` }} />
            </span>
          ))}
        </div>
        <div className="ws-viewer-head">
          <Avatar name={mine ? t('you') : name} kind="dm" src={person.avatar || undefined} size={36} seed={person.author} eager />
          <span className="ws-viewer-who">
            <span className="ws-viewer-name">{name}</span>
            <span className="ws-viewer-time">{time(item.postedAt)}</span>
          </span>
          <button type="button" className="ws-viewer-btn" aria-label={paused ? t('play') : t('pause')} aria-pressed={paused} data-testid="wa-status-pause" onClick={() => setPaused((p) => !p)}>
            {paused ? <PlayIcon /> : <PauseIcon />}
          </button>
          <button type="button" className="ws-viewer-btn" aria-label={t('close')} data-testid="wa-status-close" onClick={onClose}>
            <CloseIcon />
          </button>
        </div>
        <div className="ws-viewer-stage">
          {item.kind === 'text' || !item.mediaUrl || failed ? (
            <div className="ws-viewer-text" style={item.kind === 'text' ? { background: item.bg } : undefined} data-testid="wa-status-content">
              <p>{item.kind === 'text' ? item.body : failed || !item.mediaUrl ? t('mediaFailed') : ''}</p>
            </div>
          ) : item.kind === 'image' ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img key={item.id} className="ws-viewer-media" src={item.mediaUrl} alt={item.body || t('photo')} data-testid="wa-status-content" onError={() => setFailed(true)} />
          ) : (
            <video
              key={item.id}
              ref={video}
              className="ws-viewer-media"
              src={item.mediaUrl}
              autoPlay
              playsInline
              aria-label={item.body || t('video')}
              data-testid="wa-status-content"
              onError={() => setFailed(true)}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                if (v.duration > 0) setProgress(v.currentTime / v.duration);
              }}
              onEnded={next}
            />
          )}
          {item.kind !== 'text' && item.body && !failed && <p className="ws-viewer-caption">{item.body}</p>}
        </div>
        <button type="button" className="ws-viewer-nav ws-viewer-prev" aria-label={t('prev')} data-testid="wa-status-prev" onClick={prev} disabled={atStart}>
          <ChevronIcon dir="left" />
        </button>
        <button type="button" className="ws-viewer-nav ws-viewer-next" aria-label={t('next')} data-testid="wa-status-next" onClick={next}>
          <ChevronIcon dir="right" />
        </button>
      </div>
    </div>,
    document.body,
  );
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}
function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
      <rect x="6" y="5" width="4" height="14" rx="1" />
      <rect x="14" y="5" width="4" height="14" rx="1" />
    </svg>
  );
}
function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}
function ChevronIcon({ dir }: { dir: 'left' | 'right' }) {
  return (
    <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={dir === 'left' ? 'M15 6l-6 6 6 6' : 'M9 6l6 6-6 6'} />
    </svg>
  );
}
