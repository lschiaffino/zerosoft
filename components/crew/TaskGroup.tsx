'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { isActive, type TaskDto, type TaskGroupDto } from '@/lib/crew/types';
import { api, StatusMark } from './ui';

const POLL_MS = 5000;

/**
 * Las partes de un pedido repartido por el coordinador, en orden, con su estado: cuántas terminaron y un link a cada
 * una. Mientras alguna corre, se vuelve a pedir con la pestaña visible (solo lecturas). Solo muestra las que quien
 * mira puede ver (las suyas, o las compartidas con un repo que también ve).
 */
export default function TaskGroup({ group, currentId, currentStatus }: { group: TaskGroupDto; currentId: string; currentStatus: TaskDto['status'] }) {
  const t = useTranslations('crew.group');
  const tt = useTranslations('crew.task');
  const [parts, setParts] = useState<TaskDto[] | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    const r = await api<{ tasks: TaskDto[] }>(`/api/crew/tasks?group=${encodeURIComponent(group.id)}`);
    if (r.ok) {
      setParts(r.data.tasks);
      setError(false);
    } else setError(true);
  }, [group.id]);

  // La tarea abierta cambia de estado por su propio stream: se vuelve a leer el grupo cuando eso pasa.
  useEffect(() => {
    void load();
  }, [load, currentStatus]);

  const anyActive = (parts ?? []).some((p) => isActive(p.status));
  useEffect(() => {
    if (!anyActive) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [anyActive, load]);

  const list = parts ?? [];
  const done = list.filter((p) => p.status === 'done').length;

  return (
    <section className="cw-group" aria-labelledby="cw-group-title" data-testid="crew-group" data-parts={group.parts}>
      <div className="cw-group-head">
        <h2 id="cw-group-title" className="cw-group-title">
          {t('title', { title: group.title })}
        </h2>
        {parts && (
          <span className="ui-help num" data-testid="crew-group-progress" data-done={done} data-total={group.parts}>
            {t('progress', { done, total: group.parts })}
          </span>
        )}
      </div>
      {error ? (
        <p className="ui-error" role="alert">
          {t('loadError')}
        </p>
      ) : !parts ? (
        <p className="ui-help" role="status">
          {t('loading')}
        </p>
      ) : (
        <ol className="cw-list cw-group-list">
          {list.map((p) => (
            <li key={p.id} className="cw-row" data-testid="crew-group-part" data-status={p.status} data-part={p.group?.part ?? 0}>
              <Link href={`/app/crew/t/${p.id}`} className="cw-row-main" aria-current={p.id === currentId ? 'page' : undefined}>
                <span className="cw-row-title">{p.title}</span>
                <span className="cw-row-meta">
                  {t('part', { n: p.group?.part ?? 0, total: group.parts })}
                  <span aria-hidden="true"> · </span>
                  <span className="cw-mono">{p.branch}</span>
                </span>
              </Link>
              <span className="cw-row-side">
                <StatusMark status={p.status} />
                {p.prNumber != null && <span className="cw-row-meta">{tt('prShort', { n: p.prNumber })}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
