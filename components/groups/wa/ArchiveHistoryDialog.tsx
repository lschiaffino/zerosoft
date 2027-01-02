'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { formatDateTime } from '@/lib/utils';
import { TOUCH_QUERY, useBackLayer, useMediaQuery } from './backLayer';

type Source = 'app' | 'bulk' | 'assistant' | 'snooze' | 'phone' | 'auto' | 'api' | 'mcp';
const SOURCES: Source[] = ['app', 'bulk', 'assistant', 'snooze', 'phone', 'auto', 'api', 'mcp'];

interface Item {
  id: string;
  chatId: string;
  chatName: string;
  archived: boolean;
  source: Source;
  at: string;
  delivery: 'sent' | 'pending' | 'failed' | 'skipped' | null;
  deliveryError: string;
}

/**
 * Historial de archivado: el mismo diálogo en Inbox (/api/inbox/archive-history) y en Lines
 * (/api/groups/archive-history). Lista cada vez que un chat entró o salió de Archivados, lo más nuevo primero, con
 * desde dónde se hizo y si llegó a WhatsApp. Filtra por origen y carga más al final. Esc o el telón cierran; en el
 * teléfono es una hoja de abajo (styles/ui.css, .ui-modal).
 */
export default function ArchiveHistoryDialog({
  open,
  endpoint,
  onClose,
  onOpenChat,
  testIdPrefix,
}: {
  open: boolean;
  endpoint: string;
  onClose: () => void;
  onOpenChat?: (chatId: string) => void;
  testIdPrefix: string;
}) {
  const t = useTranslations('waCommon.archiveHistory');
  const locale = useLocale();
  const ref = useRef<HTMLDialogElement>(null);
  const [source, setSource] = useState<Source | ''>('');
  const [items, setItems] = useState<Item[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  useBackLayer(open, onClose, { enabled: useMediaQuery(TOUCH_QUERY) });

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  const load = useCallback(
    async (cursor: string | null) => {
      const my = ++seq.current;
      setLoading(true);
      setFailed(false);
      try {
        const p = new URLSearchParams({ limit: '50' });
        if (source) p.set('source', source);
        if (cursor) p.set('cursor', cursor);
        const res = await fetch(`${endpoint}?${p}`, { cache: 'no-store' });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { items: Item[]; next: string | null };
        if (my !== seq.current) return;
        setItems((prev) => (cursor ? [...prev, ...data.items] : data.items));
        setNext(data.next);
      } catch {
        if (my === seq.current) setFailed(true);
      } finally {
        if (my === seq.current) setLoading(false);
      }
    },
    [endpoint, source],
  );

  useEffect(() => {
    if (open) void load(null);
  }, [open, load]);

  const delivery = (i: Item) => {
    if (!i.delivery) return null;
    return (
      <span className={`wa-ah-delivery is-${i.delivery}`} data-testid={`${testIdPrefix}-delivery`} title={i.deliveryError || undefined}>
        {t(`delivery.${i.delivery}`)}
      </span>
    );
  };

  return (
    <dialog
      ref={ref}
      className="ui-modal wa-ah"
      aria-label={open ? t('title') : ''}
      data-testid={`${testIdPrefix}-dialog`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      {open && (
        <>
          <div className="ui-modal-head">
            <h2 className="ui-modal-title">{t('title')}</h2>
            <button type="button" className="btn btn-ghost btn-icon btn-sm wa-ah-close" aria-label={t('close')} onClick={onClose}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>
          <div className="ui-modal-body wa-ah-body">
            <label className="wa-ah-filter">
              <span>{t('filter')}</span>
              <select className="input" value={source} onChange={(e) => setSource(e.target.value as Source | '')} data-testid={`${testIdPrefix}-source`}>
                <option value="">{t('allSources')}</option>
                {SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {t(`source.${s}`)}
                  </option>
                ))}
              </select>
            </label>
            {failed && <p className="wa-ah-note">{t('error')}</p>}
            {!failed && !loading && items.length === 0 && <p className="wa-ah-note">{t('empty')}</p>}
            <ul className="wa-ah-list" data-testid={`${testIdPrefix}-list`}>
              {items.map((i) => (
                <li key={i.id} className="wa-ah-row" data-testid={`${testIdPrefix}-row`} data-chat={i.chatId}>
                  <button type="button" className="wa-ah-chat" onClick={() => onOpenChat?.(i.chatId)} disabled={!onOpenChat}>
                    <span className="wa-ah-name">{i.chatName || t('noName')}</span>
                    <span className="wa-ah-meta">
                      <span className={i.archived ? 'wa-ah-archived' : 'wa-ah-unarchived'}>{i.archived ? t('archived') : t('unarchived')}</span>
                      <span aria-hidden>·</span>
                      <span>{t(`source.${i.source}`)}</span>
                      <span aria-hidden>·</span>
                      <time dateTime={i.at}>{formatDateTime(i.at, locale)}</time>
                    </span>
                  </button>
                  {delivery(i)}
                </li>
              ))}
            </ul>
            {next && (
              <button type="button" className="btn btn-secondary wa-ah-more" onClick={() => void load(next)} disabled={loading} data-testid={`${testIdPrefix}-more`}>
                {t('more')}
              </button>
            )}
          </div>
        </>
      )}
    </dialog>
  );
}
