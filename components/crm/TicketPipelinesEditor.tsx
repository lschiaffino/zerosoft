'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { TICKET_STAGE_KINDS } from '@/lib/crm-tickets-shared';
import LeadStagesEditor from './LeadStagesEditor';
import { RemoveIcon } from './RowTools';

interface Stage {
  id: string;
  name: string;
  kind: string;
  position: number;
}

interface Pipeline {
  id: string;
  name: string;
  stages: Stage[];
}

/**
 * Pipelines de tickets (como en HubSpot): elegir uno, renombrarlo, borrarlo si
 * no tiene tickets, sumar otros (nacen con las etapas de fábrica) y editar sus
 * etapas. Solo admins editan; el resto los ve.
 */
export default function TicketPipelinesEditor({
  initial,
  canEdit,
  defaultStageNames,
}: {
  initial: Pipeline[];
  canEdit: boolean;
  /** Las etapas de fábrica en el idioma de quien crea el pipeline. */
  defaultStageNames: Array<{ name: string; kind: string }>;
}) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [pipelines, setPipelines] = useState(initial);
  const [currentId, setCurrentId] = useState(initial[0]?.id ?? '');
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const current = pipelines.find((p) => p.id === currentId) ?? pipelines[0];

  async function call(url: string, method: string, body?: unknown): Promise<Response | null> {
    setBusy(true);
    setError(null);
    const res = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const code = res ? ((await res.json().catch(() => null)) as { error?: string } | null)?.error : null;
      setError(code && t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic'));
      return null;
    }
    router.refresh();
    return res;
  }

  async function rename(v: string) {
    if (!current || !v || v === current.name) return;
    if (await call(`/api/crm/ticket-pipelines/${current.id}`, 'PATCH', { name: v })) {
      setPipelines((prev) => prev.map((p) => (p.id === current.id ? { ...p, name: v } : p)));
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    const res = await call('/api/crm/ticket-pipelines', 'POST', { name, stages: defaultStageNames });
    if (res) {
      const created = (await res.json()) as Pipeline;
      setPipelines((prev) => [...prev, created]);
      setCurrentId(created.id);
      setNewName('');
    }
  }

  async function remove() {
    if (!current) return;
    if (await call(`/api/crm/ticket-pipelines/${current.id}`, 'DELETE')) {
      const rest = pipelines.filter((p) => p.id !== current.id);
      setPipelines(rest);
      setCurrentId(rest[0]?.id ?? '');
    }
  }

  return (
    <div className="ticket-pipelines" data-testid="ticket-pipelines">
      <div className="ticket-pipelines-bar">
        <label className="ticket-pipelines-pick">
          <span className="ui-help">{t('tickets.pipelines.label')}</span>
          <select
            className="filter-select"
            value={current?.id ?? ''}
            onChange={(e) => {
              setCurrentId(e.target.value);
              setError(null);
            }}
            data-testid="ticket-pipeline-select"
          >
            {pipelines.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        {canEdit && current && (
          <span className="ticket-pipelines-edit">
            <input
              key={current.id + current.name}
              className="input"
              defaultValue={current.name}
              aria-label={t('tickets.pipelines.name')}
              maxLength={200}
              disabled={busy}
              data-testid="ticket-pipeline-name"
              onBlur={(e) => {
                const v = e.target.value.trim();
                if (v) void rename(v);
                else e.target.value = current.name;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') {
                  (e.target as HTMLInputElement).value = current.name;
                  (e.target as HTMLInputElement).blur();
                }
              }}
            />
            <button
              type="button"
              className="btn btn-ghost btn-danger btn-sm btn-icon"
              onClick={() => void remove()}
              disabled={busy || pipelines.length <= 1}
              aria-label={`${t('tickets.pipelines.delete')}: ${current.name}`}
              title={pipelines.length <= 1 ? t('errors.last_ticket_pipeline') : t('tickets.pipelines.delete')}
              data-testid="ticket-pipeline-delete"
            >
              <RemoveIcon />
            </button>
          </span>
        )}
      </div>
      {current && (
        <LeadStagesEditor
          key={current.id}
          initial={current.stages}
          canEdit={canEdit}
          endpoint="/api/crm/ticket-stages"
          kinds={TICKET_STAGE_KINDS}
          kindLabels="tickets.stageKinds"
          testId="ticket-stages"
          createExtra={{ pipelineId: current.id }}
          onChange={(stages) => setPipelines((prev) => prev.map((p) => (p.id === current.id ? { ...p, stages } : p)))}
        />
      )}
      {canEdit && (
        <form className="lead-stage-add ticket-pipelines-add" onSubmit={add}>
          <input
            className="input"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder={t('tickets.pipelines.newPlaceholder')}
            aria-label={t('tickets.pipelines.newPlaceholder')}
            maxLength={200}
            data-testid="ticket-pipeline-new"
          />
          <button type="submit" className="btn btn-secondary btn-sm" disabled={busy || !newName.trim()} data-testid="ticket-pipeline-add">
            {t('tickets.pipelines.add')}
          </button>
        </form>
      )}
      {error && <p className="form-error">{error}</p>}
    </div>
  );
}
