'use client';

import { useCallback, useId, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { starredMatches, starredMediaKind, type StarredItem } from '@/lib/wa-starred';
import { Modal, api } from '../dialog-kit';
import { StarIcon } from './icons';

/** Hoy: la hora; esta semana: el día; antes: la fecha (como la lista de WhatsApp Web). */
function whenLabel(iso: string, locale: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  if (now.getTime() - d.getTime() < 6 * 86_400_000) return d.toLocaleDateString(locale, { weekday: 'long' });
  return d.toLocaleDateString(locale, { day: 'numeric', month: 'short', year: d.getFullYear() === now.getFullYear() ? undefined : 'numeric' });
}

/**
 * Lines: si el mensaje ya está en la conversación abierta, va a él y lo marca (como un #m-<id> al abrir el chat,
 * components/groups/ChatThread.tsx). false si no está a la vista: hay que abrir su chat.
 */
export function jumpToLoadedMessage(id: string): boolean {
  const el = document.getElementById(`m-${id}`);
  if (!el) return false;
  el.scrollIntoView({ block: 'center' });
  el.classList.remove('is-target');
  void el.offsetWidth;
  el.classList.add('is-target');
  return true;
}

/** Lines: quita el destacado de un mensaje (el mismo pedido que el menú del mensaje). */
export async function unstarLinesMessage(item: StarredItem): Promise<boolean> {
  return Boolean((await api(`/api/groups/messages/${encodeURIComponent(item.id)}`, { body: { action: 'unstar' } })).data);
}

/**
 * "Mensajes destacados" de WhatsApp Web: la estrella junto al buscador de la lista abre los destacados de todos los
 * chats, lo más nuevo primero, con un filtro. Un clic abre el chat en ese mensaje (`onOpen`); la estrella de cada fila
 * le quita el destacado (`unstar`). La misma pantalla en Lines (app/api/groups/starred) y en Inbox (app/api/inbox/starred).
 */
export function StarredAllButton({
  endpoint,
  onOpen,
  unstar,
  buttonClassName,
  openClass = 'is-on',
  iconSize = 20,
}: {
  endpoint: string;
  onOpen: (item: StarredItem) => void;
  /** Quita el destacado; true si salió bien. */
  unstar: (item: StarredItem) => Promise<boolean>;
  buttonClassName: string;
  /** La clase del botón con el diálogo abierto (Lines: is-on; Inbox: is-open, como la agenda). */
  openClass?: string;
  iconSize?: number;
}) {
  const t = useTranslations('inboxWa.starredAll');
  const locale = useLocale();
  const uid = useId();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<StarredItem[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  /** Lo que se anuncia al quitar un destacado; `failed`: no se pudo. */
  const [notice, setNotice] = useState<'' | 'done' | 'failed'>('');
  const seq = useRef(0);

  const load = useCallback(async () => {
    const n = ++seq.current;
    setFailed(false);
    const res = await api<{ items: StarredItem[] }>(endpoint);
    if (n !== seq.current) return;
    if (!res.data) return setFailed(true);
    setItems(res.data.items);
  }, [endpoint]);

  const shown = useMemo(() => (items ?? []).filter((i) => starredMatches(i, q)), [items, q]);

  async function remove(item: StarredItem) {
    setBusy(item.id);
    setNotice('');
    const ok = await unstar(item);
    setBusy(null);
    if (!ok) return setNotice('failed');
    setItems((list) => (list ?? []).filter((x) => x.id !== item.id));
    setNotice('done');
  }

  function bodyOf(item: StarredItem): string {
    const kind = starredMediaKind(item.mediaType);
    const media = kind ? t(`media.${kind}`) : '';
    const text = item.body.trim() || (kind === 'document' ? item.mediaName : '');
    return media && text ? `${media} · ${text}` : media || text;
  }

  return (
    <>
      <button
        type="button"
        className={`${buttonClassName}${open ? ` ${openClass}` : ''}`}
        data-testid="starred-all-button"
        aria-haspopup="dialog"
        aria-label={t('title')}
        title={t('title')}
        onClick={() => {
          setOpen(true);
          setQ('');
          setNotice('');
          void load();
        }}
      >
        <StarIcon size={iconSize} />
      </button>
      <Modal
        open={open}
        title={t('title')}
        onClose={() => setOpen(false)}
        wide
        foot={
          <button type="button" className="btn btn-ghost" onClick={() => setOpen(false)} data-testid="starred-all-close">
            {t('close')}
          </button>
        }
      >
        <div className="gr-starred-all" data-testid="starred-all">
          {items && items.length > 0 && (
            <>
              <label className="sr-only" htmlFor={`${uid}-q`}>
                {t('search')}
              </label>
              <input
                id={`${uid}-q`}
                type="search"
                className="input"
                value={q}
                maxLength={200}
                placeholder={t('search')}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  // Enter en el filtro no cierra el diálogo.
                  if (e.key === 'Enter') e.preventDefault();
                }}
                data-testid="starred-all-search"
              />
            </>
          )}
          {failed && items === null ? (
            <p className="ui-error" role="alert">
              {t('loadError')}{' '}
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => void load()}>
                {t('retry')}
              </button>
            </p>
          ) : items === null ? (
            <p className="ui-help" aria-busy="true">
              {t('loading')}
            </p>
          ) : items.length === 0 ? (
            <div className="gr-starred-all-empty" data-testid="starred-all-empty">
              <StarIcon size={28} />
              <p className="ui-help">{t('empty')}</p>
            </div>
          ) : shown.length === 0 ? (
            <p className="ui-help" data-testid="starred-all-nomatch">
              {t('noMatch')}
            </p>
          ) : (
            <ul className="gr-starred-all-list" aria-label={t('title')}>
              {shown.map((item) => {
                const from = item.fromMe ? t('you') : item.group ? item.senderName : '';
                return (
                  <li key={item.id} className="gr-starred-all-row" data-testid="starred-all-item" data-id={item.id} data-chat={item.chatId}>
                    <button
                      type="button"
                      className="gr-starred-all-open"
                      onClick={() => {
                        setOpen(false);
                        onOpen(item);
                      }}
                      data-testid="starred-all-open"
                    >
                      <span className="gr-starred-all-head">
                        <strong className="gr-starred-all-chat">{item.chatName}</strong>
                        <time className="gr-starred-all-when" dateTime={item.sentAt}>
                          {whenLabel(item.sentAt, locale)}
                        </time>
                      </span>
                      {from && <span className="gr-starred-all-from">{from}</span>}
                      <span className="gr-starred-all-body" dir="auto">
                        {bodyOf(item)}
                      </span>
                    </button>
                    <button
                      type="button"
                      className="wa-icon-btn gr-starred-all-unstar"
                      onClick={() => void remove(item)}
                      disabled={busy === item.id}
                      aria-label={t('unstarFrom', { chat: item.chatName })}
                      title={t('unstar')}
                      data-testid="starred-all-unstar"
                    >
                      <StarIcon size={18} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="sr-only" role="status" aria-live="polite">
            {notice === 'done' ? t('unstarred') : ''}
          </p>
          {notice === 'failed' && (
            <p className="ui-error" role="alert">
              {t('unstarFailed')}
            </p>
          )}
        </div>
      </Modal>
    </>
  );
}
