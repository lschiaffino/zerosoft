'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { FIRST_UP_MAX, firstUpReasons, rankFirstUp, type FirstUpCandidate } from '@/lib/wa-first-up';
import { useRelativeTime } from '../relative-time';
import Avatar from './Avatar';
import { CheckIcon } from './icons';

export interface FirstUpItem extends FirstUpCandidate {
  name: string;
  kind: 'dm' | 'group';
  avatar?: string;
}

type Load = { state: 'loading' } | { state: 'error' } | { state: 'ok'; items: FirstUpItem[] };

const REFRESH_MS = 60_000;

/**
 * "Lo primero" (como el Home de Superhuman Mail): los tres chats que más te esperan, en el panel de la derecha
 * cuando no hay un chat abierto. Lo comparten Inbox y Lines; cada app dice de dónde salen los chats (`load`), cómo
 * se abre uno y qué es marcarlo (Hecho en Inbox, Cerrar en Lines), con Deshacer en la misma tarjeta. Se vuelve a
 * pedir cada minuto y al volver a la pestaña.
 */
export default function FirstUp({
  load,
  onOpen,
  onDone,
  onUndo,
  doneKind,
}: {
  load: () => Promise<FirstUpItem[] | null>;
  onOpen: (id: string) => void;
  onDone: (id: string) => Promise<boolean>;
  onUndo: (id: string) => Promise<boolean>;
  doneKind: 'done' | 'close';
}) {
  const t = useTranslations('groups.wa.firstUp');
  const ago = useRelativeTime();
  const headingId = useId();
  const [data, setData] = useState<Load>({ state: 'loading' });
  // Lo marcado desde la tarjeta sale ya (aunque la próxima lectura tarde) y queda para Deshacer.
  const [gone, setGone] = useState<string[]>([]);
  const [undo, setUndo] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const rootRef = useRef<HTMLElement>(null);
  const loadRef = useRef(load);
  loadRef.current = load;

  const fetchItems = useCallback(async (silent: boolean) => {
    const n = ++seq.current;
    if (!silent) setData({ state: 'loading' });
    const items = await loadRef.current().catch(() => null);
    if (n !== seq.current) return;
    if (items) setData({ state: 'ok', items: rankFirstUp(items) });
    else if (!silent) setData({ state: 'error' });
  }, []);

  useEffect(() => {
    void fetchItems(false);
    // En el teléfono el panel vacío no se ve (solo la lista): ahí no se vuelve a pedir.
    const shown = () => document.visibilityState === 'visible' && !!rootRef.current?.offsetParent;
    const id = window.setInterval(() => {
      if (shown()) void fetchItems(true);
    }, REFRESH_MS);
    const onVisible = () => {
      if (shown()) void fetchItems(true);
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [fetchItems]);

  const markDone = async (item: FirstUpItem) => {
    if (busy) return;
    setBusy(true);
    setGone((g) => [...g, item.id]);
    const ok = await onDone(item.id).catch(() => false);
    setBusy(false);
    if (!ok) {
      setGone((g) => g.filter((x) => x !== item.id));
      return;
    }
    setUndo({ id: item.id, name: item.name });
  };

  const undoDone = async () => {
    if (!undo || busy) return;
    setBusy(true);
    const ok = await onUndo(undo.id).catch(() => false);
    setBusy(false);
    if (!ok) return;
    const id = undo.id;
    setUndo(null);
    setGone((g) => g.filter((x) => x !== id));
    void fetchItems(true);
  };

  const shown = data.state === 'ok' ? data.items.filter((c) => !gone.includes(c.id)).slice(0, FIRST_UP_MAX) : [];
  const state = data.state === 'ok' ? (shown.length ? 'ok' : 'empty') : data.state;

  return (
    <section ref={rootRef} className="wa-firstup" aria-labelledby={headingId} data-testid="first-up" data-state={state}>
      <header className="wa-firstup-head">
        <h2 id={headingId} className="wa-firstup-h">
          {t('title')}
        </h2>
        <p className="wa-firstup-sub">{t('subtitle')}</p>
      </header>
      {data.state === 'loading' && (
        <ul className="wa-firstup-list" aria-busy="true">
          {[0, 1, 2].map((i) => (
            <li key={i} className="wa-firstup-skel">
              <span className="ui-skeleton ui-skeleton-row" />
            </li>
          ))}
        </ul>
      )}
      {data.state === 'error' && (
        <p className="wa-firstup-msg" role="alert">
          {t('error')}{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void fetchItems(false)} data-testid="first-up-retry">
            {t('retry')}
          </button>
        </p>
      )}
      {state === 'empty' && <p className="wa-firstup-msg" data-testid="first-up-empty">{t('empty')}</p>}
      {state === 'ok' && (
        <ul className="wa-firstup-list">
          {shown.map((c) => {
            const reasons = firstUpReasons(c);
            const when = ago(c.waitingSince);
            return (
              <li key={c.id} className="wa-firstup-item" data-testid="first-up-item" data-chat={c.id}>
                <button type="button" className="wa-firstup-open" onClick={() => onOpen(c.id)} data-testid="first-up-open">
                  <Avatar name={c.name} kind={c.kind} src={c.avatar} size={36} seed={c.id} />
                  <span className="wa-firstup-text">
                    <span className="wa-firstup-name">{c.name}</span>
                    <span className="wa-firstup-preview">{c.preview || '\u00a0'}</span>
                    <span className="wa-firstup-meta">
                      {when && <span data-testid="first-up-waiting">{t('waiting', { when })}</span>}
                      {reasons.map((r) => (
                        <span key={r} className={`wa-firstup-tag is-${r}`} data-testid="first-up-reason" data-reason={r}>
                          {t(`reason.${r}`)}
                        </span>
                      ))}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm wa-firstup-done"
                  onClick={() => void markDone(c)}
                  disabled={busy}
                  aria-label={t(doneKind === 'close' ? 'closeLabel' : 'doneLabel', { name: c.name })}
                  title={t(doneKind === 'close' ? 'close' : 'done')}
                  data-testid="first-up-done"
                >
                  <CheckIcon size={18} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="wa-firstup-undo" aria-live="polite">
        {undo && (
          <>
            <span>{t(doneKind === 'close' ? 'closed' : 'doneToast', { name: undo.name })}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void undoDone()} disabled={busy} data-testid="first-up-undo">
              {t('undo')}
            </button>
          </>
        )}
      </div>
    </section>
  );
}
