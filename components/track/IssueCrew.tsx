'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { isActive, type TaskDto } from '@/lib/crew/types';

const POLL_MS = 5000;

/** Link para empezar una tarea de Crew desde el issue (el diálogo de Crew viene lleno). */
export function crewStartHref(identifier: string): string {
  return `/app/crew?issue=${encodeURIComponent(identifier)}`;
}

/**
 * Tareas de Crew que salieron del issue, como las sesiones de agentes de código en un issue de Linear: estado en
 * vivo, la rama y el PR. Solo las que Crew deja ver a quien mira. Sin tareas no se muestra nada (se empieza desde
 * "Empezar en Crew" del menú del issue). Mientras alguna corre, se vuelve a pedir con la pestaña visible.
 */
export default function IssueCrew({ issueId, identifier }: { issueId: string; identifier: string }) {
  const t = useTranslations('track.crew');
  const [tasks, setTasks] = useState<TaskDto[]>([]);

  const load = useCallback(async () => {
    const res = await fetch(`/api/crew/tasks?issue=${encodeURIComponent(issueId)}`, { cache: 'no-store' }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { tasks?: TaskDto[] } | null;
    if (res?.ok && data?.tasks) setTasks(data.tasks);
  }, [issueId]);

  useEffect(() => {
    void load();
  }, [load]);

  const busy = tasks.some((x) => isActive(x.status));
  useEffect(() => {
    if (!busy) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, POLL_MS);
    return () => window.clearInterval(id);
  }, [busy, load]);

  if (tasks.length === 0) return null;
  return (
    <section className="track-detail-section" aria-labelledby={`track-crew-${issueId}`} data-testid="track-issue-crew">
      <h2 className="track-section-title" id={`track-crew-${issueId}`}>
        {t('title')}
        <Link href={crewStartHref(identifier)} className="btn btn-ghost btn-sm track-crew-new" data-testid="track-crew-new">
          {t('again')}
        </Link>
      </h2>
      <ul className="track-crew-list">
        {tasks.map((x) => (
          <li key={x.id} className="track-crew-item" data-testid="track-crew-task" data-status={x.status}>
            <Link href={`/app/crew/t/${x.id}`} className="track-crew-title">
              {x.title}
            </Link>
            <span className="track-crew-status" data-status={x.status} data-testid="track-crew-status">
              <i aria-hidden="true" />
              {t(`status.${x.status}`)}
            </span>
            <span className="track-crew-meta data">
              {x.repo} · {x.branch}
            </span>
            {x.prUrl ? (
              <a href={x.prUrl} target="_blank" rel="noopener noreferrer" className="track-crew-pr" data-testid="track-crew-pr">
                {t('pr', { n: x.prNumber ?? 0 })}
              </a>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
