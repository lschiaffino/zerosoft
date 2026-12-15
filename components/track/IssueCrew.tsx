'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { isActive, type TaskDto } from '@/lib/crew/types';

const POLL_MS = 5000;

/** Link para empezar una tarea de Crew desde el issue (el diálogo de Crew viene lleno). */
export function crewStartHref(identifier: string): string {
  return `/app/crew?issue=${encodeURIComponent(identifier)}`;
}

/**
 * Tareas de Crew de un issue, compartidas entre el panel Crew y la propiedad "Agente" del panel lateral: un solo
 * pedido y un solo sondeo por issue (mientras alguna corre y con la pestaña visible). `reloadIssueCrew` las vuelve a
 * pedir después de delegar.
 */
interface CrewStore {
  tasks: TaskDto[] | null;
  listeners: Set<() => void>;
  timer: number | null;
  loading: Promise<void> | null;
}
const stores = new Map<string, CrewStore>();

function storeFor(issueId: string): CrewStore {
  let s = stores.get(issueId);
  if (!s) {
    s = { tasks: null, listeners: new Set(), timer: null, loading: null };
    stores.set(issueId, s);
  }
  return s;
}

function syncPoll(issueId: string, s: CrewStore) {
  const busy = s.listeners.size > 0 && (s.tasks ?? []).some((x) => isActive(x.status));
  if (busy && s.timer === null) {
    s.timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void reloadIssueCrew(issueId);
    }, POLL_MS);
  } else if (!busy && s.timer !== null) {
    window.clearInterval(s.timer);
    s.timer = null;
  }
}

export function reloadIssueCrew(issueId: string): Promise<void> {
  const s = storeFor(issueId);
  if (s.loading) return s.loading;
  s.loading = (async () => {
    const res = await fetch(`/api/crew/tasks?issue=${encodeURIComponent(issueId)}`, { cache: 'no-store' }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { tasks?: TaskDto[] } | null;
    if (res?.ok && data?.tasks) {
      s.tasks = data.tasks;
      s.listeners.forEach((fn) => fn());
    }
    syncPoll(issueId, s);
  })().finally(() => {
    s.loading = null;
  });
  return s.loading;
}

export function useIssueCrewTasks(issueId: string, enabled = true): TaskDto[] {
  const [tasks, setTasks] = useState<TaskDto[]>(() => stores.get(issueId)?.tasks ?? []);
  useEffect(() => {
    if (!enabled) return;
    const s = storeFor(issueId);
    const fn = () => setTasks(s.tasks ?? []);
    s.listeners.add(fn);
    if (s.tasks) fn();
    void reloadIssueCrew(issueId);
    return () => {
      s.listeners.delete(fn);
      syncPoll(issueId, s);
    };
  }, [issueId, enabled]);
  return enabled ? tasks : [];
}

/**
 * Tareas de Crew que salieron del issue, como las sesiones de agentes de código en un issue de Linear: estado en
 * vivo, la rama y el PR. Solo las que Crew deja ver a quien mira. Sin tareas no se muestra nada (se empieza desde
 * "Empezar en Crew" del menú del issue o delegándole el issue a Crew en la propiedad Agente).
 */
export default function IssueCrew({ issueId, identifier }: { issueId: string; identifier: string }) {
  const t = useTranslations('track.crew');
  const tasks = useIssueCrewTasks(issueId);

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
