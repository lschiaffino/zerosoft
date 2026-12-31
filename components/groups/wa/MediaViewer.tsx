'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocale, useTranslations } from 'next-intl';
import { parseDbUtc } from '@/lib/utils';
import Avatar from './Avatar';
import { ChatIcon, Close, CopyIcon, Download, Forwarded, StarIcon } from './icons';
import { posterFrame } from './format';
import { TOUCH_QUERY, useBackLayer, useMediaQuery } from './backLayer';
import { MediaUnavailable, refetchMedia } from './MediaParts';
import { ONE_PLAYER_ATTR, startsOnItsOwnRef } from '@/lib/one-player';
import { Pip } from './icons';
import { keepPipPlaying, pipSupported } from './pip';
import { canCopyImage, copyImage, copyableImageUrl } from './copy-image';

export interface ViewerItem {
  id: string;
  url: string;
  type: string;
  name: string;
  caption: string;
  author: string;
  createdAt: string;
  /** Foto de quien lo mandó (la del chat en un 1 a 1; en un grupo, iniciales). */
  avatar?: { src: string; seed: string; kind: 'dm' | 'group' };
  /** "Ver una vez": no se copia (como en WhatsApp). */
  viewOnce?: boolean;
  /** Destacado: la estrella de la cabecera se ve llena. */
  starred?: boolean;
  /** Se puede reenviar (con `onForward`): sin esto no hay botón para este elemento. */
  forwardable?: boolean;
}

/**
 * Visor a pantalla completa de imágenes y videos del chat (como el de
 * WhatsApp Web): flechas o ←/→ para recorrer, Esc cierra, bajar el archivo y,
 * con `onShowInChat`, "Mostrar en el chat": cierra el visor y va al mensaje de
 * la foto que se está viendo (también después de recorrer la tira). "Copiar foto" (o ⌘C / Ctrl+C) pone la foto que se
 * ve en el portapapeles, como el visor de la app de escritorio de WhatsApp (components/groups/wa/copy-image.ts), y lo
 * avisa adentro del visor, que tapa los toasts de la app. Con `onStar` y `onForward`, Destacar y Reenviar en la cabecera,
 * como el visor de WhatsApp Web: la estrella destaca o quita el destacado sin cerrar; Reenviar cierra el visor y abre el
 * reenvío de ese mensaje en el chat.
 */
export default function MediaViewer({
  items,
  index,
  onIndex,
  onClose,
  onShowInChat,
  onStar,
  onForward,
  container,
}: {
  items: ViewerItem[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  /** Va al mensaje de la foto o el video (su id); sin esto no hay botón (la foto de perfil, otro chat). */
  onShowInChat?: (id: string) => void;
  /** Destaca o quita el destacado del mensaje (su id); el visor sigue abierto y la estrella sigue a `starred`. */
  onStar?: (id: string) => void;
  /** Cierra el visor y reenvía el mensaje (su id), como Reenviar en el menú del mensaje. */
  onForward?: (id: string) => void;
  /** Dónde se monta (por defecto el body): dentro de un <dialog> modal, el dialog (fuera de él todo queda inerte). */
  container?: Element | null;
}) {
  const t = useTranslations('groups.wa');
  const locale = useLocale();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => setZoom(null), [index]);
  // Teléfono: "atrás" cierra el visor y vuelve al chat.
  useBackLayer(true, onClose, { enabled: useMediaQuery(TOUCH_QUERY) });
  const it = items[index];
  // Lo que no cargó (el archivo ya no está donde estaba) y lo que volvió con "bajar de nuevo", por elemento.
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  const [fresh, setFresh] = useState<Record<string, string>>({});
  // Imagen en imagen (components/groups/wa/pip.ts): con el botón o con el de los controles del navegador, el video pasa a
  // la ventanita, se muda al body y el visor se cierra; sigue sonando mientras se usa el chat.
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [canPip, setCanPip] = useState(false);
  useEffect(() => setCanPip(pipSupported()), []);
  const [canCopy, setCanCopy] = useState(false);
  useEffect(() => setCanCopy(canCopyImage()), []);
  // Aviso de "Foto copiada" (o que no se pudo) dentro del visor; se va solo.
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  useEffect(() => {
    if (!note) return undefined;
    const timer = window.setTimeout(() => setNote(null), 2500);
    return () => window.clearTimeout(timer);
  }, [note]);
  const closeNow = useRef(onClose);
  useEffect(() => {
    closeNow.current = onClose;
  }, [onClose]);
  // La ref del video, estable (no corre en cada render): un sonido a la vez (lib/one-player.ts, arranca solo y pausa
  // lo otro) y, al entrar en imagen en imagen, mudarlo al body y cerrar el visor.
  const videoMounted = useCallback((el: HTMLVideoElement | null) => {
    if (!el) return undefined;
    videoRef.current = el;
    const stopOne = startsOnItsOwnRef(el);
    const enter = () => {
      if (keepPipPlaying(el)) closeNow.current();
    };
    el.addEventListener('enterpictureinpicture', enter);
    return () => {
      stopOne?.();
      el.removeEventListener('enterpictureinpicture', enter);
    };
  }, []);

  const current = items[index];
  const copySrc = current ? (fresh[current.id] ?? current.url) : '';
  const copyable = Boolean(canCopy && current && current.type.startsWith('image/') && !current.viewOnce && !broken[current.id] && copyableImageUrl(copySrc));
  const copyCurrent = useCallback(() => {
    if (!copyable) return;
    copyImage(copySrc).then(
      () => setNote({ text: t('photoCopied') }),
      () => setNote({ text: t('copyPhotoFailed'), error: true }),
    );
  }, [copyable, copySrc, t]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'c' && !window.getSelection()?.toString()) {
        // ⌘C / Ctrl+C copia la foto, como en la app de escritorio de WhatsApp (si no hay texto elegido).
        e.preventDefault();
        copyCurrent();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (e.key === 'ArrowLeft' && index > 0) onIndex(index - 1);
      else if (e.key === 'ArrowRight' && index < items.length - 1) onIndex(index + 1);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [index, items.length, onClose, onIndex, copyCurrent]);

  if (!it || typeof document === 'undefined') return null;
  const src = fresh[it.id] ?? it.url;
  const markBroken = () => setBroken((b) => ({ ...b, [it.id]: true }));
  const isVideo = it.type.startsWith('video/');
  const when = parseDbUtc(it.createdAt).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return createPortal(
    <div className="wa-viewer" role="dialog" aria-modal="true" aria-label={t('viewer')}>
      <header className="wa-viewer-head">
        <span className="wa-viewer-who">
          <Avatar name={it.author} kind={it.avatar?.kind ?? 'dm'} src={it.avatar?.src ?? ''} seed={it.avatar?.seed ?? it.author} size={40} />
          <span className="wa-viewer-who-text">
            <strong>{it.author}</strong>
            <span>{when}</span>
          </span>
        </span>
        <span className="wa-viewer-count">
          {index + 1} / {items.length}
        </span>
        {onShowInChat && (
          <button
            type="button"
            className="wa-icon-btn"
            data-testid="viewer-show-in-chat"
            onClick={() => {
              onClose();
              onShowInChat(it.id);
            }}
            aria-label={t('viewerShowInChat')}
            title={t('viewerShowInChat')}
          >
            <ChatIcon />
          </button>
        )}
        {copyable && (
          <button type="button" className="wa-icon-btn" data-testid="viewer-copy-photo" onClick={copyCurrent} aria-label={t('copyPhoto')} title={t('copyPhoto')}>
            <CopyIcon />
          </button>
        )}
        {onStar && (
          <button
            type="button"
            className="wa-icon-btn wa-viewer-star"
            data-testid="viewer-star"
            data-on={it.starred ? '' : undefined}
            aria-pressed={Boolean(it.starred)}
            onClick={() => onStar(it.id)}
            aria-label={it.starred ? t('unstar') : t('star')}
            title={it.starred ? t('unstar') : t('star')}
          >
            <StarIcon />
          </button>
        )}
        {onForward && it.forwardable && (
          <button
            type="button"
            className="wa-icon-btn"
            data-testid="viewer-forward"
            onClick={() => {
              onClose();
              onForward(it.id);
            }}
            aria-label={t('viewerForward')}
            title={t('viewerForward')}
          >
            <Forwarded />
          </button>
        )}
        <a className="wa-icon-btn" href={src} download={it.name || undefined} target="_blank" rel="noreferrer" aria-label={t('download')} title={t('download')}>
          <Download />
        </a>
        {canPip && isVideo && !broken[it.id] && (
          <button
            type="button"
            className="wa-icon-btn"
            data-testid="viewer-pip"
            onClick={() => void videoRef.current?.requestPictureInPicture().catch(() => undefined)}
            aria-label={t('viewerPip')}
            title={t('viewerPip')}
          >
            <Pip />
          </button>
        )}
        <button ref={closeRef} type="button" className="wa-icon-btn" onClick={onClose} aria-label={t('closeViewer')} title={t('closeViewer')}>
          <Close />
        </button>
      </header>
      <div className="wa-viewer-stage" onClick={(e) => e.target === e.currentTarget && onClose()}>
        <button type="button" className="wa-viewer-nav is-prev" onClick={() => onIndex(index - 1)} disabled={index === 0} aria-label={t('previous')}>
          ‹
        </button>
        {broken[it.id] ? (
          // No cargó: se puede volver a pedir acá mismo (y dice si ya no está), en vez de un visor en negro.
          <MediaUnavailable
            key={it.id}
            kind={it.type.startsWith('video/') ? 'video' : 'image'}
            onRetry={it.url.startsWith('/') ? refetchMedia(it.url) : undefined}
            onRecovered={(u) => {
              setFresh((f) => ({ ...f, [it.id]: u }));
              setBroken((b) => ({ ...b, [it.id]: false }));
            }}
          />
        ) : it.type.startsWith('video/') ? (
          <video key={it.id} {...{ [ONE_PLAYER_ATTR]: '' }} ref={videoMounted} src={src} controls autoPlay playsInline onError={markBroken} />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={it.id}
            src={src}
            onError={markBroken}
            alt={it.caption || it.name}
            className={zoom ? 'is-zoomed' : ''}
            style={zoom ? { transformOrigin: `${zoom.x}% ${zoom.y}%` } : undefined}
            onClick={(e) => {
              // Clic: acerca al doble donde se tocó; otro clic vuelve.
              if (zoom) return setZoom(null);
              const r = e.currentTarget.getBoundingClientRect();
              setZoom({ x: ((e.clientX - r.left) / r.width) * 100, y: ((e.clientY - r.top) / r.height) * 100 });
            }}
          />
        )}
        <button type="button" className="wa-viewer-nav is-next" onClick={() => onIndex(index + 1)} disabled={index >= items.length - 1} aria-label={t('next')}>
          ›
        </button>
      </div>
      <p className="wa-viewer-note" role="status" data-testid="viewer-note" data-error={note?.error ? '' : undefined} hidden={!note}>
        {note?.text}
      </p>
      {it.caption && <p className="wa-viewer-caption">{it.caption}</p>}
      {items.length > 1 && (
        <ul className="wa-viewer-strip" aria-label={t('viewer')}>
          {items.map((x, i) => (
            <li key={x.id}>
              <button type="button" className={i === index ? 'is-on' : ''} onClick={() => onIndex(i)} aria-label={x.name || `${i + 1}`} aria-current={i === index || undefined}>
                {x.type.startsWith('video/') ? (
                  <video src={posterFrame(x.url)} preload="metadata" muted tabIndex={-1} aria-hidden="true" />
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={x.url} alt="" loading="lazy" />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>,
    container ?? document.body,
  );
}
