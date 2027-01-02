'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import Avatar from '@/components/groups/wa/Avatar';
import { useMounted } from '@/components/ui/useMounted';
import { firstUnviewed, type StatusList, type StatusPerson } from '@/lib/wa-statuses-core';
import StatusViewer from './StatusViewer';
import StatusComposer from './StatusComposer';

export interface StatusLine {
  id: string;
  name: string;
}

/**
 * Estados de WhatsApp en Lines y en Inbox, como en WhatsApp Web: "Mi estado" arriba (con el botón para publicar uno
 * de texto), después "Recientes" (con algo sin ver) y "Vistos". Al tocar a alguien se abre el visor a pantalla
 * completa en su primer estado sin ver (components/wa-status/StatusViewer.tsx).
 */
export default function StatusView({ app, initial, lines }: { app: 'lines' | 'inbox'; initial: StatusList; lines: StatusLine[] }) {
  const t = useTranslations('inboxWa.stories');
  const base = app === 'lines' ? '/api/groups/status' : '/api/inbox/status';
  const [list, setList] = useState<StatusList>(initial);
  const [open, setOpen] = useState<{ queue: StatusPerson[]; person: number; item: number } | null>(null);
  const [composing, setComposing] = useState(false);
  // La fila que abrió el visor (por su clave: al cerrar puede haber pasado a "Vistos" y ser otro elemento).
  const opener = useRef<string>('');
  const listRef = useRef<HTMLElement>(null);
  const mounted = useMounted();

  const reload = useCallback(async () => {
    const res = await fetch(base, { cache: 'no-store' }).catch(() => null);
    if (!res?.ok) return;
    const data = (await res.json().catch(() => null)) as { list?: StatusList } | null;
    if (data?.list) setList(data.list);
  }, [base]);

  // Lo nuevo aparece sin recargar: al volver a la pestaña y cada minuto mientras se ve (no con el visor abierto).
  useEffect(() => {
    if (open) return;
    const onFocus = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    document.addEventListener('visibilitychange', onFocus);
    const timer = window.setInterval(onFocus, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', onFocus);
      window.clearInterval(timer);
    };
  }, [open, reload]);

  // Lo visto se anota en la base en tandas chicas (y en la lista de una vez, para el anillo).
  const pendingSeen = useRef(new Set<string>());
  const flushTimer = useRef<number | null>(null);
  const flush = useCallback(() => {
    flushTimer.current = null;
    const ids = [...pendingSeen.current];
    pendingSeen.current.clear();
    if (ids.length) void fetch(base, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'seen', ids }) }).catch(() => null);
  }, [base]);
  useEffect(() => () => flush(), [flush]);
  const markSeen = useCallback(
    (id: string) => {
      setList((cur) => {
        const touch = (p: StatusPerson) => {
          if (!p.items.some((it) => it.id === id && !it.viewed)) return p;
          const items = p.items.map((it) => (it.id === id ? { ...it, viewed: true } : it));
          return { ...p, items, allViewed: items.every((it) => it.viewed) };
        };
        return { ...cur, recent: cur.recent.map(touch), viewed: cur.viewed.map(touch) };
      });
      pendingSeen.current.add(id);
      if (flushTimer.current === null) flushTimer.current = window.setTimeout(flush, 800);
    },
    [flush],
  );

  // Al cerrar el visor, quien quedó visto del todo pasa a "Vistos" (como en WhatsApp, recién al cerrar).
  const close = useCallback(() => {
    setOpen(null);
    setList((cur) => {
      const all = [...cur.recent, ...cur.viewed].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
      return { ...cur, recent: all.filter((p) => !p.allViewed), viewed: all.filter((p) => p.allViewed) };
    });
    flush();
    window.setTimeout(() => listRef.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(opener.current)}"]`)?.focus(), 0);
  }, [flush]);

  const queue = useMemo(() => [...list.recent, ...list.viewed], [list]);
  const keyOf = (p: StatusPerson) => (p.author === 'me' ? 'me' : `${p.accountId}-${p.author}`);
  const openPerson = (p: StatusPerson) => {
    opener.current = keyOf(p);
    const q = p.author === 'me' ? [p] : queue;
    const at = Math.max(0, q.findIndex((x) => x === p));
    // Los propios abren en el último (lo recién publicado); los de otros, en el primero sin ver.
    setOpen({ queue: q, person: at, item: p.author === 'me' ? p.items.length - 1 : firstUnviewed(p) });
  };

  const time = (iso: string) => {
    if (!mounted) return '';
    const d = new Date(iso);
    const hm = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const today = new Date();
    const y = new Date(today);
    y.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return t('today', { time: hm });
    if (d.toDateString() === y.toDateString()) return t('yesterday', { time: hm });
    return d.toLocaleDateString();
  };

  const row = (p: StatusPerson, kind: 'recent' | 'viewed') => {
    const seen = p.items.filter((it) => it.viewed).length;
    return (
      <li key={keyOf(p)}>
        <button type="button" className="ws-row" data-testid="wa-status-person" data-key={keyOf(p)} data-viewed={kind === 'viewed' ? '1' : '0'} onClick={() => openPerson(p)}>
          <StatusRing total={p.items.length} seen={seen}>
            <Avatar name={p.name || t('unknown')} kind="dm" src={p.avatar || undefined} size={44} seed={p.author} />
          </StatusRing>
          <span className="ws-row-text">
            <span className="ws-row-name">{p.name || t('unknown')}</span>
            <span className="ws-row-sub">{time(p.lastAt)}</span>
          </span>
        </button>
      </li>
    );
  };

  const empty = list.recent.length === 0 && list.viewed.length === 0;
  const mine = list.mine;
  return (
    <div className="ws-status" data-testid="wa-status">
      <section ref={listRef} className="ws-list" aria-labelledby="ws-list-title">
        <div className="ws-list-head">
          <h2 id="ws-list-title" className="ws-list-title">
            {t('title')}
          </h2>
          {lines.length > 0 && (
            <button type="button" className="btn btn-ghost btn-sm ws-add" data-testid="wa-status-add" aria-label={t('add')} title={t('add')} onClick={() => setComposing(true)}>
              <PlusIcon />
            </button>
          )}
        </div>
        <div className="ws-mine">
          <button
            type="button"
            className="ws-row"
            data-testid="wa-status-mine"
            data-key="me"
            onClick={() => (mine ? openPerson(mine) : lines.length > 0 ? setComposing(true) : undefined)}
            disabled={!mine && lines.length === 0}
          >
            {mine ? (
              <StatusRing total={mine.items.length} seen={mine.items.length}>
                <Avatar name={t('you')} kind="dm" size={44} seed="me" />
              </StatusRing>
            ) : (
              <span className="ws-ring ws-ring-none">
                <Avatar name={t('you')} kind="dm" size={44} seed="me" />
              </span>
            )}
            <span className="ws-row-text">
              <span className="ws-row-name">{t('mine')}</span>
              <span className="ws-row-sub">{mine ? t('mineCount', { count: mine.items.length }) : lines.length > 0 ? t('mineEmpty') : t('mineNoLine')}</span>
            </span>
          </button>
        </div>
        {empty ? (
          <div className="ws-empty" data-testid="wa-status-empty">
            <p className="ws-empty-title">{t('empty')}</p>
            <p className="ws-empty-body">{t('emptyHint')}</p>
          </div>
        ) : (
          <>
            {list.recent.length > 0 && (
              <>
                <h3 className="ws-section">{t('recent')}</h3>
                <ul className="ws-people" data-testid="wa-status-recent">
                  {list.recent.map((p) => row(p, 'recent'))}
                </ul>
              </>
            )}
            {list.viewed.length > 0 && (
              <>
                <h3 className="ws-section">{t('viewed')}</h3>
                <ul className="ws-people" data-testid="wa-status-viewed">
                  {list.viewed.map((p) => row(p, 'viewed'))}
                </ul>
              </>
            )}
          </>
        )}
      </section>
      <div className="ws-pane" aria-hidden="true">
        <span className="ws-pane-icon">
          <StatusIcon />
        </span>
        <p className="ws-pane-title">{t('pick')}</p>
        <p className="ws-pane-body">{t('pickHint')}</p>
      </div>
      {open && (
        <StatusViewer
          queue={open.queue}
          start={{ person: open.person, item: open.item }}
          mine={open.queue[0]?.author === 'me'}
          time={time}
          onSeen={markSeen}
          onClose={close}
        />
      )}
      {composing && (
        <StatusComposer
          base={base}
          lines={lines}
          onClose={() => setComposing(false)}
          onPosted={() => {
            setComposing(false);
            void reload();
          }}
        />
      )}
    </div>
  );
}

/** El anillo de WhatsApp alrededor de la foto: un tramo por estado, los vistos apagados. */
function StatusRing({ total, seen, children }: { total: number; seen: number; children: ReactNode }) {
  const n = Math.max(1, Math.min(total, 30));
  const r = 25;
  const c = 2 * Math.PI * r;
  const gap = n > 1 ? 3 : 0;
  const seg = c / n - gap;
  return (
    <span className="ws-ring">
      <svg className="ws-ring-svg" viewBox="0 0 54 54" width="54" height="54" aria-hidden="true">
        {Array.from({ length: n }, (_, i) => (
          <circle
            key={i}
            cx="27"
            cy="27"
            r={r}
            fill="none"
            strokeWidth="2.5"
            className={i < seen ? 'ws-ring-seen' : 'ws-ring-new'}
            strokeDasharray={`${seg} ${c - seg}`}
            strokeDashoffset={-i * (c / n) + c / 4}
          />
        ))}
      </svg>
      {children}
    </span>
  );
}

function PlusIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function StatusIcon() {
  return (
    <svg viewBox="0 0 24 24" width="48" height="48" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true">
      <path d="M12 3a9 9 0 0 1 6.36 2.64" />
      <path d="M20.36 9.5A9 9 0 0 1 19.5 17" />
      <path d="M16.5 20a9 9 0 0 1-9 0" />
      <path d="M4.5 17A9 9 0 0 1 3.64 9.5" />
      <path d="M5.64 5.64A9 9 0 0 1 9 3.5" />
      <circle cx="12" cy="12" r="4" />
    </svg>
  );
}
