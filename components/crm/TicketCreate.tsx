'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { usePathname, useRouter } from '@/i18n/navigation';
import QuickModal, { useKeyShortcut } from '@/components/app/QuickModal';
import RecordCombobox, { type ComboOption } from './RecordCombobox';
import { CRM_TICKET_PRIORITIES, CRM_TICKET_SOURCES } from '@/lib/crm-tickets-shared';

/** Contactos que no entraron en la lista precargada: busca en el servidor. */
async function searchContacts(q: string): Promise<ComboOption[]> {
  const res = await fetch(`/api/crm/contacts?q=${encodeURIComponent(q)}&pageSize=20`);
  if (!res.ok) return [];
  const data = (await res.json()) as { rows: Array<{ id: string; first_name?: string; last_name?: string; email?: string }> };
  return data.rows.map((c) => ({ value: c.id, label: [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email || '' }));
}

interface Option {
  value: string;
  label: string;
}

interface TicketCreateProps {
  contacts: Option[];
  companies: Option[];
  owners: Option[];
  /** Pipelines de tickets con sus etapas (en orden). */
  pipelines: Array<Option & { stages: Option[] }>;
  /** El pipeline con el que abre (el del tablero o la lista); si no, el primero. */
  defaultPipelineId?: string;
  defaultOwner: string;
  /** Contacto, empresa o negocio fijos (desde su ficha). */
  fixedContactId?: string;
  fixedCompanyId?: string;
  fixedDealId?: string;
  /** primary: CTA del header con atajo C y ?new=1; secondary: botón de una ficha; empty: el del estado vacío. */
  variant?: 'primary' | 'secondary' | 'empty';
  label?: string;
}

/**
 * Alta de un ticket en un modal (como "Crear ticket" de HubSpot): nombre,
 * descripción, contacto, empresa, owner, etapa, prioridad y fuente.
 */
export default function TicketCreate({
  contacts,
  companies,
  owners,
  pipelines,
  defaultPipelineId,
  defaultOwner,
  fixedContactId,
  fixedCompanyId,
  fixedDealId,
  variant = 'primary',
  label,
}: TicketCreateProps) {
  const t = useTranslations('crm');
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const primary = variant === 'primary';
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [contactId, setContactId] = useState(fixedContactId ?? '');
  const [companyId, setCompanyId] = useState(fixedCompanyId ?? '');
  const [ownerId, setOwnerId] = useState(defaultOwner);
  const startPipeline = pipelines.find((p) => p.value === defaultPipelineId) ?? pipelines[0];
  const [pipelineId, setPipelineId] = useState(startPipeline?.value ?? '');
  const stages = pipelines.find((p) => p.value === pipelineId)?.stages ?? [];
  const [stageId, setStageId] = useState(startPipeline?.stages[0]?.value ?? '');
  const [priority, setPriority] = useState('');
  const [source, setSource] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useKeyShortcut('c', () => setOpen(true), primary && !open);

  useEffect(() => {
    if (!primary || searchParams.get('new') !== '1') return;
    setOpen(true);
    const params = new URLSearchParams(searchParams.toString());
    params.delete('new');
    router.replace(params.size ? `${pathname}?${params}` : pathname);
  }, [primary, searchParams, pathname, router]);

  const canSubmit = !!name.trim();

  function close() {
    setOpen(false);
    setName('');
    setDescription('');
    setPriority('');
    setSource('');
    setPipelineId(startPipeline?.value ?? '');
    setStageId(startPipeline?.stages[0]?.value ?? '');
    setError(null);
    if (!fixedContactId) setContactId('');
    if (!fixedCompanyId) setCompanyId('');
  }

  async function submit() {
    if (!canSubmit || busy) {
      if (!canSubmit) setError(t('tickets.form.needName'));
      return;
    }
    setBusy(true);
    setError(null);
    const res = await fetch('/api/crm/tickets', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: name.trim(),
        description: description.trim() || undefined,
        contactId: contactId || null,
        companyId: companyId || null,
        dealId: fixedDealId || null,
        ownerId: ownerId || null,
        pipelineId: pipelineId || undefined,
        stageId: stageId || undefined,
        priority,
        source,
      }),
    }).catch(() => null);
    setBusy(false);
    if (res?.status === 201) {
      const created = (await res.json()) as { id: string };
      close();
      router.push(`/app/crm/tickets/${created.id}`);
      router.refresh();
      return;
    }
    const code = res ? ((await res.json().catch(() => null)) as { error?: string } | null)?.error : null;
    setError(code && t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic'));
  }

  const buttonLabel = label ?? t('tickets.newCta');
  return (
    <>
      <button
        type="button"
        className={primary ? 'btn btn-primary btn-sm' : variant === 'empty' ? 'btn btn-primary' : 'btn btn-secondary btn-sm'}
        onClick={() => setOpen(true)}
        data-testid={primary ? 'ticket-new' : undefined}
      >
        {buttonLabel}
        {primary && (
          <kbd className="kbd" aria-hidden>
            C
          </kbd>
        )}
      </button>
      <QuickModal
        open={open}
        onClose={close}
        title={t('tickets.newTitle')}
        onSubmit={submit}
        submitLabel={busy ? t('common.creating') : t('common.create')}
        cancelLabel={t('common.cancel')}
        submitDisabled={!canSubmit}
        busy={busy}
        error={error}
      >
        <input
          data-autofocus
          className="qm-title"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={t('tickets.form.namePlaceholder')}
          aria-label={t('tickets.form.name')}
          maxLength={200}
          data-testid="ticket-form-name"
        />
        <label className="qm-field">
          <span>{t('tickets.form.description')}</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={5000} data-testid="ticket-form-description" />
        </label>
        <div className="qm-row">
          <div className="qm-field">
            <span>{t('tickets.form.contact')}</span>
            <RecordCombobox
              options={contacts}
              value={contactId}
              onChange={setContactId}
              disabled={!!fixedContactId}
              noneLabel={t('leads.form.noContact')}
              placeholder={t('leads.form.searchContact')}
              ariaLabel={t('tickets.form.contact')}
              search={searchContacts}
            />
          </div>
          <label className="qm-field">
            <span>{t('tickets.form.company')}</span>
            <select value={companyId} onChange={(e) => setCompanyId(e.target.value)} disabled={!!fixedCompanyId}>
              <option value="">{t('leads.form.noCompany')}</option>
              {companies.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {pipelines.length > 1 && (
          <div className="qm-row">
            <label className="qm-field">
              <span>{t('tickets.form.pipeline')}</span>
              <select
                value={pipelineId}
                onChange={(e) => {
                  setPipelineId(e.target.value);
                  setStageId(pipelines.find((p) => p.value === e.target.value)?.stages[0]?.value ?? '');
                }}
                data-testid="ticket-form-pipeline"
              >
                {pipelines.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
        <div className="qm-row">
          <label className="qm-field">
            <span>{t('tickets.form.stage')}</span>
            <select value={stageId} onChange={(e) => setStageId(e.target.value)} data-testid="ticket-form-stage">
              {stages.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="qm-field">
            <span>{t('tickets.form.priority')}</span>
            <select value={priority} onChange={(e) => setPriority(e.target.value)} data-testid="ticket-form-priority">
              <option value="">{t('tickets.form.noPriority')}</option>
              {CRM_TICKET_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {t(`tickets.priority.${p}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="qm-row">
          <label className="qm-field">
            <span>{t('tickets.form.owner')}</span>
            <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
              {owners.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="qm-field">
            <span>{t('tickets.form.source')}</span>
            <select value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="">{t('tickets.form.noSource')}</option>
              {CRM_TICKET_SOURCES.map((s) => (
                <option key={s} value={s}>
                  {t(`tickets.source.${s}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </QuickModal>
    </>
  );
}
