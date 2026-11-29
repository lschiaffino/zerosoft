import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { ensureLeadStages, listLeads } from '@/lib/crm-leads';
import type { OwnerScope } from '@/lib/crm-visibility';
import { visibleRecordIds } from '@/lib/crm-record-scope';
import { optionHelpersFor } from '@/lib/crm-property-options';
import LeadCreate from './LeadCreate';

/**
 * Leads de un contacto o una empresa (pestaña Relacionados), con el alta de
 * un lead nuevo ya asociado.
 */
export default async function RelatedLeads({
  workspaceId,
  contactId,
  companyId,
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
  contactName?: string;
  companyName?: string;
  scope: OwnerScope;
  locale: string;
  owners: Array<{ value: string; label: string }>;
  defaultOwner: string;
}) {
  const t = await getTranslations({ locale, namespace: 'crm' });
  const [stages, { rows }, crmOpts] = await Promise.all([
    ensureLeadStages(workspaceId, {}),
    listLeads(workspaceId, { contactId, companyId, ownerScope: scope, pageSize: 50 }),
    // Origen: las opciones activas del workspace (Ajustes › Datos).
    optionHelpersFor(workspaceId, t),
  ]);
  // El deal de un lead convertido puede ser de otra persona: su nombre solo va si quien mira lo puede ver.
  const visibleDeals = await visibleRecordIds(
    workspaceId,
    'crm_deals',
    rows.flatMap((l) => (l.deal_id ? [l.deal_id] : [])),
    scope,
  );
  return (
    <section className="record-block" data-testid="related-leads">
      <div className="assoc-head">
        <h2 className="assoc-title">
          {t('leads.contactLeads')} <span className="num muted">{rows.length}</span>
        </h2>
        <LeadCreate
          variant="secondary"
          label={t('leads.createForContact')}
          contacts={contactId ? [{ value: contactId, label: contactName ?? '' }] : []}
          companies={companyId ? [{ value: companyId, label: companyName ?? '' }] : []}
          owners={owners}
          stages={stages.filter((s) => s.kind === 'open').map((s) => ({ value: s.id, label: s.name }))}
          sources={crmOpts.choices('source')}
          defaultOwner={defaultOwner}
          fixedContactId={contactId}
          fixedCompanyId={companyId}
        />
      </div>
      {rows.length === 0 ? (
        <p className="muted">{t('leads.noLeads')}</p>
      ) : (
        <ul className="record-summary-list">
          {rows.map((l) => (
            <li key={l.id}>
              <Link href={`/app/crm/leads/${l.id}`}>{l.name}</Link>
              <span className="muted">
                {l.stage_name ?? '—'}
                {l.deal_name && l.deal_id && visibleDeals.has(l.deal_id) ? ` · ${l.deal_name}` : ''}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
