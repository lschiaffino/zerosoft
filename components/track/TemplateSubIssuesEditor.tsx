'use client';

import { useTranslations } from 'next-intl';
import type { TrackStatusRow } from '@/lib/db';
import type { ProjectMember } from '@/lib/track-data';
import { TEMPLATE_SUB_ISSUES_MAX } from '@/lib/track-schema';
import type { TemplateSubIssue } from '@/lib/track-template-sub-issues';
import TrackIcon from './TrackIcon';

/** Sub-issue mientras se edita: una clave local para React y el resto como se guarda. */
export interface DraftSubIssue extends TemplateSubIssue {
  key: string;
}

let seq = 0;
const nextKey = () => `sub-${Date.now().toString(36)}-${(seq++).toString(36)}`;

export function toDraftSubIssues(list: TemplateSubIssue[]): DraftSubIssue[] {
  return list.map((s) => ({ ...s, key: nextKey() }));
}

/** Lo que se manda al guardar: sin filas sin título. */
export function fromDraftSubIssues(list: DraftSubIssue[]): TemplateSubIssue[] {
  return list
    .filter((s) => s.title.trim())
    .map(({ key: _key, ...s }) => ({
      ...s,
      title: s.title.trim(),
      statusId: s.statusId || null,
      priority: s.priority && s.priority !== 'none' ? s.priority : null,
      assigneeId: s.assigneeId || null,
    }));
}

/**
 * Sub-issues de una plantilla (como en Linear): título, estado, prioridad y
 * asignado de cada uno; se crean con el issue. La descripción y la estimación
 * que vengan por la API se conservan al editar.
 */
export default function TemplateSubIssuesEditor({
  idPrefix,
  value,
  onChange,
  statuses,
  members,
}: {
  idPrefix: string;
  value: DraftSubIssue[];
  onChange: (next: DraftSubIssue[]) => void;
  statuses: TrackStatusRow[];
  members: ProjectMember[];
}) {
  const t = useTranslations('track');
  const patch = (i: number, p: Partial<DraftSubIssue>) => onChange(value.map((s, j) => (j === i ? { ...s, ...p } : s)));
  const add = () => {
    onChange([...value, { key: nextKey(), title: '' }]);
    // El título del nuevo recibe el foco cuando ya está en pantalla.
    window.setTimeout(() => {
      const rows = document.querySelectorAll<HTMLInputElement>(`[data-sub-prefix="${idPrefix}"] [data-testid="track-template-sub-title"]`);
      rows[rows.length - 1]?.focus();
    }, 0);
  };

  return (
    <fieldset className="track-form-fields track-template-subs" data-testid="track-template-subs" data-sub-prefix={idPrefix}>
      <legend className="label">{t('templates.subIssues')}</legend>
      <p className="ui-help">{t('templates.subIssuesHelp')}</p>
      {value.length > 0 && (
        <ol className="track-template-sub-list">
          {value.map((s, i) => {
            const p = `${idPrefix}-sub-${s.key}`;
            return (
              <li key={s.key} className="track-template-sub" data-testid="track-template-sub">
                <input
                  id={`${p}-title`}
                  className="input track-template-sub-title"
                  value={s.title}
                  maxLength={500}
                  placeholder={t('templates.subIssueTitlePlaceholder')}
                  aria-label={t('templates.subIssueTitle')}
                  onChange={(e) => patch(i, { title: e.target.value })}
                  onKeyDown={(e) => {
                    // Enter en el último agrega otro (como la lista de sub-issues del issue).
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      if (i === value.length - 1 && s.title.trim() && value.length < TEMPLATE_SUB_ISSUES_MAX) add();
                    }
                  }}
                  data-testid="track-template-sub-title"
                />
                <select
                  className="select track-template-sub-status"
                  value={s.statusId ?? ''}
                  aria-label={t('templates.status')}
                  onChange={(e) => patch(i, { statusId: e.target.value || null })}
                  data-testid="track-template-sub-status"
                >
                  <option value="">{t('templates.unset')}</option>
                  {statuses.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
                <select
                  className="select track-template-sub-priority"
                  value={s.priority && s.priority !== 'none' ? s.priority : ''}
                  aria-label={t('templates.priority')}
                  onChange={(e) => patch(i, { priority: (e.target.value || null) as DraftSubIssue['priority'] })}
                  data-testid="track-template-sub-priority"
                >
                  <option value="">{t('priorities.none')}</option>
                  {(['urgent', 'high', 'medium', 'low'] as const).map((pr) => (
                    <option key={pr} value={pr}>
                      {t(`priorities.${pr}`)}
                    </option>
                  ))}
                </select>
                <select
                  className="select track-template-sub-assignee"
                  value={s.assigneeId ?? ''}
                  aria-label={t('templates.assignee')}
                  onChange={(e) => patch(i, { assigneeId: e.target.value || null })}
                  data-testid="track-template-sub-assignee"
                >
                  <option value="">{t('templates.unset')}</option>
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name || m.email}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-icon track-template-sub-remove"
                  onClick={() => onChange(value.filter((_, j) => j !== i))}
                  aria-label={t('templates.removeSubIssue', { name: s.title.trim() || String(i + 1) })}
                  title={t('templates.removeSubIssue', { name: s.title.trim() || String(i + 1) })}
                  data-testid="track-template-sub-remove"
                >
                  <TrackIcon name="close" size={14} />
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {value.length < TEMPLATE_SUB_ISSUES_MAX && (
        <button type="button" className="btn btn-sm track-template-sub-add" onClick={add} data-testid="track-template-add-sub">
          {t('templates.addSubIssue')}
        </button>
      )}
    </fieldset>
  );
}
