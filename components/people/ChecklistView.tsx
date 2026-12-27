'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { Checklist } from '@/lib/people-onboarding';
import { api, Bar, useDay, useErrorText } from './people-ui';

/** Una checklist de onboarding u offboarding con sus tareas para marcar. */
export default function ChecklistView({
  checklist: c,
  onChange,
  showPerson = false,
  canRemind = false,
}: {
  checklist: Checklist;
  onChange: () => void;
  showPerson?: boolean;
  /** HR: botón para recordar a quienes tienen tareas abiertas (una vez por día). */
  canRemind?: boolean;
}) {
  const t = useTranslations('people');
  const day = useDay();
  const errText = useErrorText();
  const [error, setError] = useState('');
  const [reminded, setReminded] = useState('');
  const [reminding, setReminding] = useState(false);
  // Marcado optimista: el tilde cambia al instante y vuelve atrás si la API falla.
  const [local, setLocal] = useState<Record<string, boolean>>({});
  const today = new Date().toISOString().slice(0, 10);
  const toggle = async (id: string, done: boolean) => {
    setError('');
    setLocal((x) => ({ ...x, [id]: done }));
    const res = await api(`/api/people/tasks/${id}`, { method: 'PATCH', json: { done } });
    if (!res.ok) {
      setLocal((x) => ({ ...x, [id]: !done }));
      return setError(errText(res.data.error));
    }
    onChange();
  };
  const remind = async () => {
    setError('');
    setReminded('');
    setReminding(true);
    const res = await api<{ reminded: number }>(`/api/people/checklists/${c.id}/remind`, { method: 'POST' });
    setReminding(false);
    if (!res.ok) return setError(errText(res.data.error));
    setReminded(t('onboarding.reminded', { count: res.data.reminded }));
  };
  const tasks = c.tasks.map((t) => (t.id in local ? { ...t, done: local[t.id] } : t));
  const doneCount = tasks.filter((t) => t.done).length;
  return (
    <section className="ppl-panel" data-testid="people-checklist" aria-label={c.name}>
      <div className="ppl-panel-head">
        <h2 className="ppl-panel-title">
          {showPerson ? (
            <>
              <Link href={`/app/people/${c.employeeId}?tab=onboarding`}>{c.employeeName}</Link>
              <span className="ppl-muted"> · {c.name}</span>
            </>
          ) : (
            c.name
          )}
          <span className={`badge ${c.kind === 'offboarding' ? 'badge-warn' : 'badge-info'}`}>{t(`onboarding.kinds.${c.kind}`)}</span>
        </h2>
        <span className="ppl-checklist-meta">
          <span className="ppl-muted">{t('onboarding.progress', { done: doneCount, total: c.total })}</span>
          {canRemind && doneCount < c.total && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void remind()} disabled={reminding} data-testid="people-checklist-remind">
              {t('onboarding.remind')}
            </button>
          )}
        </span>
      </div>
      <Bar value={doneCount} max={c.total} label={t('onboarding.progress', { done: doneCount, total: c.total })} />
      <ul className="ppl-tasks">
        {tasks.map((task) => {
          const late = !task.done && task.dueDate != null && task.dueDate < today;
          return (
            <li key={task.id} className={`ppl-task${task.done ? ' is-done' : ''}`}>
              <label className="ppl-check">
                <input type="checkbox" checked={task.done} disabled={!task.canToggle} onChange={(e) => void toggle(task.id, e.target.checked)} />
                <span>
                  <span className="ppl-task-title">{task.title}</span>
                  <span className="ppl-rowmeta">
                    {t(`onboarding.assignees.${task.assignee}`)}
                    {task.assigneeName && ` (${task.assigneeName})`}
                    {task.dueDate && (
                      <span className={late ? 'ppl-warn' : undefined}>
                        {' · '}
                        {late ? t('onboarding.overdue', { date: day(task.dueDate) }) : t('onboarding.due', { date: day(task.dueDate) })}
                      </span>
                    )}
                  </span>
                  {task.description && <span className="ppl-rowmeta">{task.description}</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      {reminded && (
        <p className="ppl-hint" role="status" data-testid="people-checklist-reminded">
          {reminded}
        </p>
      )}
      {error && (
        <p className="ppl-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
