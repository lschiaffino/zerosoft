'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Modal } from '../dialog-kit';
import { inBatches, type MarkAllPage } from '@/lib/wa-mark-all-read';
import { collectZeroRows, zeroIds, ZERO_AGES, type ZeroAge, type ZeroRow } from '@/lib/wa-zero';
import '@/styles/wa-zero.css';

/**
 * Llegar a cero en Lines (Get Me To Zero de Superhuman), lo mismo que el de Inbox (components/inbox/ZeroDialog.tsx):
 * elegir desde cuándo (más de un día, una semana, un mes, o todos), ver cuántos chats de la lista abierta serían y
 * archivarlos de una vez. Los fijados quedan. La lista se recorre una vez al abrir (con los filtros, la carpeta y la
 * línea que estén puestos) y el conteo de cada opción sale de ahí. El aviso de después, con Deshacer, lo da la bandeja.
 */
export default function LinesZeroDialog<T extends ZeroRow>({
  open,
  where,
  listKey,
  fetchPage,
  archive,
  onClose,
  onDone,
}: {
  open: boolean;
  /** El nombre de la lista abierta (Bandeja, una carpeta, una lista guardada), para el texto. */
  where: string;
  /** La consulta de la lista: si cambia con el diálogo abierto, se vuelve a contar. */
  listKey: string;
  fetchPage: (cursor: string) => Promise<MarkAllPage<T> | null>;
  /** Archiva una tanda (hasta 200); true si salió. */
  archive: (ids: string[]) => Promise<boolean>;
  onClose: () => void;
  /** Los archivados (para deshacer), si quedaron más afuera y si una tanda falló a mitad de camino. */
  onDone: (ids: string[], more: boolean, failed: boolean) => void;
}) {
  const t = useTranslations('inbox.zero');
  const [age, setAge] = useState<ZeroAge>('week');
  // La lista recorrida: null mientras carga, 'error' si una página no llegó.
  const [list, setList] = useState<{ rows: ZeroRow[]; complete: boolean } | 'error' | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  const fetchRef = useRef(fetchPage);
  useEffect(() => {
    fetchRef.current = fetchPage;
  });

  useEffect(() => {
    if (!open) return;
    setAge('week');
    setFailed(false);
    setList(null);
    const mine = ++seq.current;
    void collectZeroRows(fetchRef.current).then((r) => {
      if (mine === seq.current) setList(r ?? 'error');
    });
  }, [open, listKey]);

  const pick = list && list !== 'error' ? zeroIds(list.rows, age, { complete: list.complete }) : null;
  const n = pick ? pick.ids.length : null;

  const confirm = async () => {
    if (busy || !pick || !pick.ids.length) return;
    setBusy(true);
    setFailed(false);
    const done: string[] = [];
    for (const part of inBatches(pick.ids, 200)) {
      if (!(await archive(part))) {
        setBusy(false);
        if (!done.length) return setFailed(true);
        return onDone(done, true, true);
      }
      done.push(...part);
    }
    setBusy(false);
    onDone(done, pick.more, false);
  };

  return (
    <Modal
      open={open}
      title={t('title')}
      onClose={onClose}
      onSubmit={() => void confirm()}
      busy={busy}
      foot={
        <>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} disabled={busy}>
            {t('cancel')}
          </button>
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !n} aria-busy={busy || undefined} data-testid="lines-zero-confirm">
            {n ? t('confirm', { n }) : t('confirmNone')}
          </button>
        </>
      }
    >
      <div className="wa-zero" data-testid="lines-zero-dialog">
        <p className="ui-help">{t('help', { where })}</p>
        <fieldset className="wa-zero-ages">
          <legend className="sr-only">{t('olderThan')}</legend>
          {ZERO_AGES.map((a) => (
            <label key={a} className="wa-zero-age">
              <input type="radio" name="lines-zero-age" value={a} checked={age === a} onChange={() => setAge(a)} data-testid={`lines-zero-age-${a}`} autoFocus={a === 'week'} />
              <span>{t(`ages.${a}`)}</span>
            </label>
          ))}
        </fieldset>
        <p className="wa-zero-count" role="status" aria-live="polite" aria-busy={list === null} data-testid="lines-zero-count" data-n={n ?? ''}>
          {list === 'error' ? t('countError') : n === null ? t('counting') : n === 0 ? t('none') : pick?.more ? t('countMore', { n }) : t('count', { n })}
        </p>
        <p className="ui-help wa-zero-dim">{t('pinnedStay')}</p>
        {failed && (
          <p className="ui-error" role="alert">
            {t('error')}
          </p>
        )}
      </div>
    </Modal>
  );
}
