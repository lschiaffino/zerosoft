'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { SharedItem, SharedMessage, TeamPerson, ThreadTeam as Team } from '@/lib/inbox/team';
import Avatar from '@/components/groups/wa/Avatar';
import { ArrowLeft, FilterIcon, PinIcon } from '@/components/groups/wa/icons';
import { ContextMenu, type ContextMenuAnchor, type ContextMenuItem } from '@/components/ui/ContextMenu';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import EmptyState from '@/components/ui/EmptyState';
import PageHeader from '@/components/ui/PageHeader';
import { pushUrl } from '@/components/app/shallowNav';
import { api, shortWhen } from './api';
import { phoneLabel } from './wa/util';
import ThreadTeam, { LIVE_MS } from './ThreadTeam';
import ChatViewers from '@/components/groups/wa/ChatViewers';
import SharedMedia from './SharedMedia';
import { byMyOrder, byOwnerOrder, hasOwnerOrder, OWNER_ORDER_KEY } from './shared-order';
import { useVisiblePoll } from '@/lib/use-visible-poll';

type View = { thread: { id: string; title: string; channel: string; kind: string; handle: string; owner: TeamPerson }; messages: SharedMessage[]; team: Team };

const personName = (p: Pick<TeamPerson, 'name' | 'email'>) => p.name || p.email;

/** Base de la URL (con el prefijo de idioma de la página) de Compartidos conmigo. */
function sharedUrl(id: string | null): string {
  const path = window.location.pathname;
  const at = path.indexOf('/app/inbox');
  const prefix = at > 0 ? path.slice(0, at) : '';
  return `${prefix}/app/inbox/shared${id ? `/${encodeURIComponent(id)}` : ''}`;
}

/**
 * Inbox › Compartidos conmigo (/app/inbox/shared[/<hilo>]): los hilos de correo y chats de WhatsApp que compañeros
 * del workspace compartieron con vos (lib/inbox/team.ts). Se leen (con sus fotos, archivos y el correo con formato;
 * SharedMedia), se comentan con @menciones y se deja un borrador de respuesta que la dueña manda desde su cuenta
 * (ThreadTeam, lib/inbox/team-drafts.ts); con "puede responder", se le responde al cliente desde la cuenta de la
 * dueña. Dos paneles en escritorio, uno por vez en el teléfono.
 */
export default function InboxShared({ initial, openId: firstOpen }: { initial: SharedItem[]; openId: string | null }) {
  const t = useTranslations('inbox.shared');
  const te = useTranslations('inbox.errors');
  const locale = useLocale();
  const [items, setItems] = useState<SharedItem[]>(initial);
  const [openId, setOpenId] = useState<string | null>(firstOpen);
  const [view, setView] = useState<View | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; revoked?: boolean } | null>(null);
  const openRef = useRef(openId);
  openRef.current = openId;
  // "Como lo tiene quien compartió": sus fijados primero y en qué carpeta suya está cada conversación. Se recuerda en
  // este navegador; no se guarda en el servidor ni cambia nada de la dueña.
  const [ownerOrder, setOwnerOrder] = useState(false);
  useEffect(() => {
    try {
      setOwnerOrder(window.localStorage.getItem(OWNER_ORDER_KEY) === '1');
    } catch {
      // Sin storage: arranca apagado.
    }
  }, []);
  const toggleOwnerOrder = () => {
    setOwnerOrder((on) => {
      try {
        window.localStorage.setItem(OWNER_ORDER_KEY, on ? '0' : '1');
      } catch {
        // Sin storage: dura lo que dura la página.
      }
      return !on;
    });
  };
  const orderBtn = useRef<HTMLButtonElement>(null);
  const [orderMenu, setOrderMenu] = useState<ContextMenuAnchor | null>(null);
  // El menú se cierra en el pointerdown de afuera; si ese pointerdown fue sobre este mismo botón, el click que sigue
  // no lo vuelve a abrir (tocar el botón con el menú abierto lo cierra, como cualquier menú). Se compara con la hora
  // del propio evento: un cierre anterior (Esc, elegir una opción) nunca se come el click siguiente, por rápido que sea.
  const orderClosedAt = useRef(-1);
  const skipOrderClick = useRef(false);
  const closeOrderMenu = () => {
    orderClosedAt.current = performance.now();
    setOrderMenu(null);
  };
  const openOrderMenu = () => {
    const el = orderBtn.current;
    if (skipOrderClick.current) {
      skipOrderClick.current = false;
      return;
    }
    if (!el) return;
    const r = el.getBoundingClientRect();
    setOrderMenu({ x: r.left, y: r.bottom + 4, label: t('orderMenu'), returnFocus: el });
  };
  const canOwnerOrder = hasOwnerOrder(items);
  const asOwner = ownerOrder && canOwnerOrder;
  // Sin "como quien compartió" vale el orden propio: lo que quien mira se fijó para sí, primero.
  const shown = useMemo(() => (asOwner ? byOwnerOrder(items) : byMyOrder(items)), [asOwner, items]);
  const pinMine = async (threadId: string, pinned: boolean) => {
    setItems((list) => list.map((x) => (x.threadId === threadId ? { ...x, myPinned: pinned } : x)));
    const r = await api<{ shared: SharedItem[] }>('/api/inbox/team', { method: 'POST', json: { op: 'pinMine', thread: threadId, pinned } });
    if (r.ok) setItems(r.data.shared);
    else void reloadList();
  };
  // "Copiar a mi orden": mi orden queda como lo tiene hoy quien compartió, y de ahí lo cambio sin tocar lo suyo.
  const copyOwnerOrder = async () => {
    const r = await api<{ shared: SharedItem[] }>('/api/inbox/team', { method: 'POST', json: { op: 'copyOwnerOrder' } });
    if (!r.ok) return;
    setItems(r.data.shared);
    if (ownerOrder) toggleOwnerOrder();
    setToast({ text: t('ownerCopied') });
  };

  const reloadList = useCallback(async () => {
    const r = await api<{ shared: SharedItem[] }>('/api/inbox/team');
    if (r.ok) setItems(r.data.shared);
  }, []);

  useEffect(() => {
    if (!openId) {
      setView(null);
      return;
    }
    let live = true;
    setErr(null);
    setView(null);
    void api<View>(`/api/inbox/team?view=${encodeURIComponent(openId)}`).then((r) => {
      if (!live) return;
      if (r.ok) setView(r.data);
      else setErr(r.data.error || 'generic');
    });
    return () => {
      live = false;
    };
  }, [openId]);

  // En vivo, como la pestaña Equipo: los mensajes nuevos del hilo abierto y la lista (comentarios, hilos que llegan o
  // se van) se releen cada 10 s con la pestaña a la vista. La primera vuelta ya la hizo la carga.
  const polled = useRef(false);
  useVisiblePoll(
    async () => {
      if (!polled.current) {
        polled.current = true;
        return;
      }
      void reloadList();
      const id = openId;
      if (!id) return;
      const r = await api<View>(`/api/inbox/team?view=${encodeURIComponent(id)}`);
      // Otro hilo abierto mientras tanto, o ya no se puede ver (lo resuelve la pestaña Equipo): se deja lo que hay.
      if (r.ok && openRef.current === id) setView((v) => (v && v.thread.id === id ? { ...v, thread: r.data.thread, messages: r.data.messages, team: r.data.team } : v));
    },
    LIVE_MS,
    { unfocusedMs: 60_000 },
  );

  // Atrás y adelante del navegador cambian el hilo abierto.
  useEffect(() => {
    const onPop = () => {
      const m = /\/app\/inbox\/shared\/([^/?#]+)/.exec(window.location.pathname);
      setOpenId(m ? decodeURIComponent(m[1]) : null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const open = (id: string | null) => {
    if (id) setToast(null);
    setOpenId(id);
    pushUrl(sharedUrl(id));
  };

  // Guardar pisa los fijados propios: si hay alguno que cambiaría, se pregunta antes. Si no, se guarda directo.
  const [confirmCopy, setConfirmCopy] = useState(false);
  const askCopyOwnerOrder = () => {
    if (items.some((x) => x.myPinned && x.ownerPinned !== x.myPinned)) setConfirmCopy(true);
    else void copyOwnerOrder();
  };
  // Primero lo reversible (volver), después guardar, separado.
  const orderItems: ContextMenuItem[] = asOwner
    ? [
        { key: 'off', label: t('ownerOrderOff'), onSelect: toggleOwnerOrder },
        { key: 'save', label: t('ownerCopy'), onSelect: askCopyOwnerOrder, divider: true },
      ]
    : [{ key: 'on', label: t('ownerOrderOn'), onSelect: toggleOwnerOrder }];

  const errText = (code: string) => (te.has(code) ? te(code as 'generic') : te('generic'));

  return (
    <div className="ui-page ib-shared" data-testid="inbox-shared">
      <PageHeader title={t('title')} description={t('desc')} />
      {toast && (
        <p className="ib-help" role="status" data-testid={toast.revoked ? 'inbox-shared-revoked' : undefined}>
          {toast.text}
        </p>
      )}
      <div className={`ib-shared-split${openId ? ' has-open' : ''}`}>
        <nav className="ib-shared-list" aria-label={t('title')}>
          {/* Una sola entrada: "Orden" abre el menú con ver como lo organiza quien compartió, guardarlo en mi orden y volver. */}
          {canOwnerOrder && (
            <div className="ib-shared-order">
              <button
                ref={orderBtn}
                type="button"
                className={`btn btn-ghost btn-sm ib-shared-order-btn${asOwner ? ' is-on' : ''}`}
                aria-haspopup="menu"
                aria-expanded={orderMenu !== null}
                onPointerDown={(e) => {
                  skipOrderClick.current = orderClosedAt.current >= e.timeStamp;
                }}
                onClick={openOrderMenu}
                data-testid="inbox-shared-owner-order"
                data-on={asOwner ? '1' : '0'}
              >
                <FilterIcon size={18} />
                <span>{asOwner ? t('orderMenuOn') : t('orderMenu')}</span>
              </button>
              {asOwner && (
                <p className="ib-dim ib-shared-order-help" data-testid="inbox-shared-owner-help">
                  {t('ownerOrderHelp')}
                </p>
              )}
              <ContextMenu anchor={orderMenu} items={orderItems} onClose={closeOrderMenu} />
              <ConfirmDialog
                open={confirmCopy}
                title={t('copyTitle')}
                body={t('copyBody')}
                confirmLabel={t('copyConfirm')}
                cancelLabel={t('cancel')}
                onConfirm={() => {
                  setConfirmCopy(false);
                  void copyOwnerOrder();
                }}
                onCancel={() => setConfirmCopy(false)}
              />
            </div>
          )}
          {items.length === 0 ? (
            <EmptyState product="inbox" compact title={t('emptyTitle')} body={t('emptyBody')} />
          ) : (
            <ul data-testid="inbox-shared-list">
              {shown.map((x) => {
                const label = x.title || (x.channel === 'whatsapp' ? phoneLabel(x.handle) : x.handle);
                return (
                  <li key={x.threadId} className="ib-shared-item">
                    <button
                      type="button"
                      className={`ib-shared-row${x.threadId === openId ? ' is-open' : ''}`}
                      aria-current={x.threadId === openId ? 'true' : undefined}
                      onClick={() => open(x.threadId)}
                      data-testid="inbox-shared-row"
                      data-thread={x.threadId}
                      data-owner-pinned={asOwner && x.ownerPinned ? '1' : undefined}
                      data-my-pinned={!asOwner && x.myPinned ? '1' : undefined}
                    >
                      <Avatar name={label} kind={x.kind === 'group' ? 'group' : 'dm'} seed={x.threadId} size={36} />
                      <span className="ib-shared-main">
                        <span className="ib-shared-top">
                          <span className="ib-shared-title" dir="auto">
                            {label}
                          </span>
                          {asOwner && x.ownerPinned && (
                            <span className="ib-shared-pin" role="img" aria-label={t('ownerPinned', { name: personName(x.owner) })} title={t('ownerPinned', { name: personName(x.owner) })}>
                              <PinIcon size={14} />
                            </span>
                          )}
                          {x.lastMessageAt && <span className="ib-dim ib-shared-when">{shortWhen(x.lastMessageAt, locale)}</span>}
                        </span>
                        <span className="ib-dim ib-shared-sub">
                          {x.channel === 'gmail' ? t('email') : t('whatsapp')} · {t('from', { name: personName(x.owner) })}
                          {x.comments > 0 && ` · ${t('comments', { n: x.comments })}`}
                        </span>
                        {asOwner && x.ownerFolders.length > 0 && (
                          <span className="ib-dim ib-shared-sub" data-testid="inbox-shared-owner-folders">
                            {t('ownerFolders', { n: x.ownerFolders.length, names: x.ownerFolders.join(', ') })}
                          </span>
                        )}
                      </span>
                    </button>
                    {!asOwner && (
                      <button
                        type="button"
                        className={`ib-shared-mypin${x.myPinned ? ' is-on' : ''}`}
                        aria-pressed={x.myPinned}
                        aria-label={x.myPinned ? t('unpinMine', { name: label }) : t('pinMine', { name: label })}
                        title={x.myPinned ? t('unpinMineShort') : t('pinMineShort')}
                        onClick={() => void pinMine(x.threadId, !x.myPinned)}
                        data-testid="inbox-shared-mypin"
                      >
                        <PinIcon size={16} />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </nav>
        <section className="ib-shared-view" aria-live="polite">
          {!openId ? (
            <p className="ib-dim ib-shared-pick">{items.length ? t('pick') : ''}</p>
          ) : err ? (
            <div className="ib-convo-msg" role="alert">
              <p>{errText(err)}</p>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => open(null)}>
                {t('back')}
              </button>
            </div>
          ) : !view ? (
            <div className="ib-convo-msg" aria-busy="true">
              <span className="ui-skeleton ui-skeleton-title" />
              <span className="ui-skeleton ui-skeleton-row" />
              <span className="ui-skeleton ui-skeleton-row" />
            </div>
          ) : (
            <div className="ib-shared-thread" data-testid="inbox-shared-thread">
              <header className="ib-shared-head">
                <button type="button" className="btn btn-ghost btn-sm btn-icon ib-shared-back" onClick={() => open(null)} aria-label={t('back')} data-testid="inbox-shared-back">
                  <ArrowLeft size={18} />
                </button>
                <div className="ib-shared-headtext">
                  <h2 className="ib-h2" dir="auto">
                    {view.thread.title || (view.thread.channel === 'whatsapp' ? phoneLabel(view.thread.handle) : view.thread.handle)}
                  </h2>
                  <p className="ib-dim ib-shared-sub">
                    {view.thread.channel === 'gmail' ? t('email') : t('whatsapp')} · {t('from', { name: personName(view.thread.owner) })}
                  </p>
                </div>
              </header>
              <p className="ib-help ib-shared-note">{view.team.canReply ? t('canReplyNote', { name: personName(view.thread.owner) }) : t('readOnly')}</p>
              <ol className="ib-shared-msgs" data-testid="inbox-shared-messages">
                {view.messages.map((m) => (
                  <li key={m.id} className={`ib-shared-msg${m.fromMe ? ' is-me' : ''}`} data-testid="inbox-shared-message">
                    <div className="ib-shared-msg-head">
                      <span className="ib-team-name">{m.fromMe ? personName(view.thread.owner) : m.senderName || view.thread.title}</span>
                      <time className="ib-dim" dateTime={m.sentAt}>
                        {shortWhen(m.sentAt, locale)}
                      </time>
                    </div>
                    {m.subject && view.thread.channel === 'gmail' && <p className="ib-shared-subject">{m.subject}</p>}
                    {m.revoked ? (
                      <p className="ib-dim">{t('deleted')}</p>
                    ) : (
                      <>
                        <SharedMedia m={m} owner={personName(view.thread.owner)} />
                        {/* Correo con formato: el texto ya está en el marco (se ve igual que en el hilo de la dueña). */}
                        {m.body && !m.hasHtml && (
                          <p className="ib-shared-body" dir="auto">
                            {m.body}
                          </p>
                        )}
                        {!m.hasMedia && m.mediaType && <p className="ib-dim">{t('attachment', { name: m.mediaName || m.mediaType })}</p>}
                      </>
                    )}
                  </li>
                ))}
              </ol>
              {/* Quién más tiene el hilo abierto (la dueña u otra persona del equipo) o está respondiendo. */}
              <ChatViewers target={{ app: 'inbox', threadId: view.thread.id }} input={() => document.getElementById(`ib-team-draft-input-${view.thread.id}`) as HTMLTextAreaElement | null} />
              <ThreadTeam
                key={view.thread.id}
                threadId={view.thread.id}
                initial={view.team}
                onError={(code) => setToast({ text: errText(code) })}
                onSent={() => {
                  // La respuesta recién mandada (desde la cuenta de la dueña) aparece en el hilo sin esperar la relectura.
                  const id = view.thread.id;
                  void api<View>(`/api/inbox/team?view=${encodeURIComponent(id)}`).then((r) => {
                    if (r.ok && openRef.current === id) setView((v) => (v && v.thread.id === id ? { ...v, thread: r.data.thread, messages: r.data.messages, team: r.data.team } : v));
                  });
                }}
                onLeft={(why) => {
                  if (why === 'revoked') setToast({ text: t('revoked', { name: personName(view.thread.owner) }), revoked: true });
                  setItems((xs) => xs.filter((x) => x.threadId !== view.thread.id));
                  open(null);
                  void reloadList();
                }}
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
