import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { ensureTicketPipelines, listTickets } from '@/lib/crm-tickets';
import type { OwnerScope } from '@/lib/crm-visibility';
import TicketCreate from './TicketCreate';

/**
 * Tickets de un contacto, una empresa o un negocio (columna Relacionados de
 * su ficha, como la tarjeta Tickets de HubSpot), con el alta de un ticket ya
 * asociado. Solo los tickets que la persona ve.
 */
export default async function RelatedTickets({
  workspaceId,
  contactId,
  companyId,
  dealId,
  contactName,
  companyName,
  scope,
  locale,
  owners,
  defaultOwner,
}: {
  workspaceId: string;
  contactId?: string;
  companyId?: string;
  dealId?: string;
  contactName?: string;
  companyName?: string;
  scope: OwnerScope;
  locale: string;
  owners: Array<{ value: string; label: string }>;
  defaultOwner: string;
}) {
  const t = await getTranslations({ locale, namespace: 'crm' });
  const [pipelines, { rows, total }] = await Promise.all([
    ensureTicketPipelines(workspaceId, {}),
    listTickets(workspaceId, { contactId, companyId, dealId, ownerScope: scope, pageSize: 50, sort: 'newest' }),
  ]);
  return (
    <section className="record-block" data-testid="related-tickets">
      <div className="assoc-head">
        <h2 className="assoc-title">
          {t('tickets.title')} <span className="num muted">{total}</span>
        </h2>
        <TicketCreate
          variant="secondary"
          label={t('tickets.createHere')}
          contacts={contactId ? [{ value: contactId, label: contactName ?? '' }] : []}
          companies={companyId ? [{ value: companyId, label: companyName ?? '' }] : []}
          owners={owners}
          pipelines={pipelines.map((p) => ({ value: p.id, label: p.name, stages: p.stages.map((s) => ({ value: s.id, label: s.name })) }))}
          defaultOwner={defaultOwner}
          fixedContactId={contactId}
          fixedCompanyId={companyId}
          fixedDealId={dealId}
        />
      </div>
      {rows.length === 0 ? (
        <p className="muted">{t('tickets.noTickets')}</p>
      ) : (
        <ul className="record-summary-list">
          {rows.map((r) => (
            <li key={r.id}>
              <Link href={`/app/crm/tickets/${r.id}`}>{r.name}</Link>
              <span className="muted">
                {r.stage_name ?? '—'}
                {r.priority ? ` · ${t(`tickets.priority.${r.priority}` as 'tickets.priority.low')}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
