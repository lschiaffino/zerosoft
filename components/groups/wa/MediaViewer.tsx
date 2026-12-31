'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocale, useTranslations } from 'next-intl';
import { parseDbUtc } from '@/lib/utils';
import Avatar from './Avatar';
import { ChatIcon, Close, CopyIcon, Download, Forwarded, Plus, Smiley, StarIcon } from './icons';
import EmojiPicker from './EmojiPicker';
import { useDismiss } from './useDismiss';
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
  /** Se puede reaccionar (con `onReact`): sin esto no hay botón para este elemento. */
  reactable?: boolean;
  /** La reacción propia ('' o sin esto: ninguna); el botón de reaccionar la muestra en lugar de la carita. */
  reaction?: string;
}

/**
 * Visor a pantalla completa de imágenes y videos del chat (como el de
 * WhatsApp Web): flechas o ←/→ para recorrer, Esc cierra, bajar el archivo y,
 * con `onShowInChat`, "Mostrar en el chat": cierra el visor y va al mensaje de
 * la foto que se está viendo (también después de recorrer la tira). "Copiar foto" (o ⌘C / Ctrl+C) pone la foto que se
 * ve en el portapapeles, como el visor de la app de escritorio de WhatsApp (components/groups/wa/copy-image.ts), y lo
 * avisa adentro del visor, que tapa los toasts de la app. Con `onStar` y `onForward`, Destacar y Reenviar en la cabecera,
 * como el visor de WhatsApp Web: la estrella destaca o quita el destacado sin cerrar; Reenviar cierra el visor y abre el
 * reenvío de ese mensaje en el chat. Con `onReact`, Reaccionar (la carita) abre la barra rápida de emojis bajo el botón y
 * su "+" todos los emojis, como el visor de WhatsApp Web: elegir reacciona sin cerrar el visor, el mismo emoji la quita y
 * el botón muestra la reacción propia. Un clic afuera o Esc cierran solo la barra (no el visor).
 */
export default function MediaViewer({
  items,
  index,
  onIndex,
  onClose,
  onShowInChat,
  onStar,
  onForward,
  onReact,
  quickEmojis = ['👍', '❤️', '😂', '😮', '😢', '🙏'],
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
  /** Reacciona al mensaje (su id) con el emoji; el padre lo quita si ya era el propio. El visor sigue abierto. */
  onReact?: (id: string, emoji: string) => void;
  /** Los de la barra rápida (los mismos que la del chat). */
  quickEmojis?: string[];
  /** Dónde se monta (por defecto el body): dentro de un <dialog> modal, el dialog (fuera de él todo queda inerte). */
  container?: Element | null;
}) {
  const t = useTranslations('groups.wa');
  const locale = useLocale();
  const closeRef = useRef<HTMLButtonElement>(null);
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  // Reaccionar: la barra rápida o todos los emojis, bajo el botón; se cierra al pasar a otra foto.
  const [reacting, setReacting] = useState<'quick' | 'full' | null>(null);
  const reactBtnRef = useRef<HTMLButtonElement>(null);
  const reactPopRef = useRef<HTMLDivElement>(null);
  const [reactLeft, setReactLeft] = useState<number | null>(null);
  // El clic afuera que cerró todos los emojis no cierra el visor ni acerca la foto (la barra rápida se lo traga sola).
  const dismissedAt = useRef(0);
  const justDismissed = () => performance.now() - dismissedAt.current < 600;
  useEffect(() => {
    setZoom(null);
    setReacting(null);
  }, [index]);
  useDismiss(reacting === 'quick', () => setReacting(null), [reactPopRef, reactBtnRef], { escape: false, swallow: true });
  // Bajo el botón, alineado a su derecha, sin salirse de la pantalla.
  useLayoutEffect(() => {
    const b = reactBtnRef.current?.getBoundingClientRect();
    const w = reactPopRef.current?.offsetWidth ?? 0;
    if (!reacting || !b) return setReactLeft(null);
    setReactLeft(Math.max(8, Math.min(b.right - w, window.innerWidth - w - 8)));
  }, [reacting]);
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

  // El foco va a Cerrar al abrir y al pasar de foto; no cuando se abre o cierra la barra de reacciones (ahí vuelve al botón).
  useEffect(() => {
    closeRef.current?.focus();
  }, [index]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Con la barra de reacciones abierta, Esc la cierra a ella sola y las teclas son de los emojis (flechas, buscar).
      if (reacting) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setReacting(null);
          reactBtnRef.current?.focus();
        }
        return;
      }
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
  }, [index, items.length, onClose, onIndex, copyCurrent, reacting]);

  if (!it || typeof document === 'undefined') return null;
  const src = fresh[it.id] ?? it.url;
  const markBroken = () => setBroken((b) => ({ ...b, [it.id]: true }));
  const isVideo = it.type.startsWith('video/');
  const pickReaction = (emoji: string) => {
    setReacting(null);
    reactBtnRef.current?.focus();
    onReact?.(it.id, emoji);
  };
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
        {onReact && it.reactable && (
          <button
            ref={reactBtnRef}
            type="button"
            className="wa-icon-btn wa-viewer-react-btn"
            data-testid="viewer-react"
            data-emoji-toggle=""
            data-on={it.reaction ? '' : undefined}
            aria-haspopup="true"
            aria-expanded={Boolean(reacting)}
            onClick={() => setReacting(reacting ? null : 'quick')}
            aria-label={t('viewerReact')}
            title={t('viewerReact')}
          >
            {it.reaction ? <span className="wa-viewer-react-mine">{it.reaction}</span> : <Smiley />}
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
      {reacting && onReact && it.reactable && (
        <div ref={reactPopRef} className="wa-viewer-react" data-testid="viewer-react-pop" style={{ left: reactLeft ?? -9999 }}>
          {reacting === 'quick' ? (
            <span className="gr-emoji-picker" role="group" aria-label={t('viewerReact')} data-testid="viewer-quick-react">
              {quickEmojis.map((e) => (
                <button key={e} type="button" className={it.reaction === e ? 'is-mine' : ''} aria-pressed={it.reaction === e} onClick={() => pickReaction(e)} aria-label={e}>
                  {e}
                </button>
              ))}
              <button type="button" data-testid="viewer-react-more" onClick={() => setReacting('full')} aria-label={t('reactions.more')} title={t('reactions.more')}>
                <Plus size={20} />
              </button>
            </span>
          ) : (
            <EmojiPicker
              onPick={pickReaction}
              onClose={(reason) => {
                setReacting(null);
                if (reason === 'outside') dismissedAt.current = performance.now();
                else reactBtnRef.current?.focus();
              }}
            />
          )}
        </div>
      )}
      <div className="wa-viewer-stage" onClick={(e) => e.target === e.currentTarget && !justDismissed() && onClose()}>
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
              if (justDismissed()) return undefined;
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
