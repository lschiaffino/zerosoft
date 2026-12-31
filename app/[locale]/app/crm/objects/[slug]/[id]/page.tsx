import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { getUserTimeZone } from '@/lib/user-tz';
import { notFound } from 'next/navigation';
import { requireUser } from '@/lib/session';
import { canSeeOwner, scopeAnd, sessionScope } from '@/lib/crm-visibility';
import { sessionChatReader } from '@/lib/crm-chat-privacy';
import { getDb } from '@/lib/db';
import { getObjectBySlug, getRecord, objectEntity, recordLinks } from '@/lib/crm-objects';
import { listTimeline, parseCustom } from '@/lib/crm';
import { fieldAccessFor, redactCustomJson, sessionFieldViewer } from '@/lib/crm-field-perms';
import { ownerOptions } from '@/lib/crm-owners';
import LocalDate from '@/components/ui/LocalDate';
import { withActivityFiles } from '@/lib/crm-files';
import { withRecordAppEvents } from '@/lib/crm-app-events';
import RecordMoreMenu from '@/components/crm/RecordMoreMenu';
import RecordTitle from '@/components/crm/RecordTitle';
import DangerDelete from '@/components/crm/DangerDelete';
import Timeline from '@/components/crm/Timeline';
import NextTaskBanner from '@/components/crm/NextTaskBanner';
import PropertiesPanel, { type PropField, type PropSection } from '@/components/crm/PropertiesPanel';
import AssociationPanel from '@/components/crm/AssociationPanel';
import RelatedObjectRecords from '@/components/crm/RelatedObjectRecords';
import { customFieldSections, customPropFields } from '@/components/crm/customPropFields';
import { linkObjectRecord, setObjectLinkLabels, unlinkObjectRecord } from '@/components/crm/objectActions';
import { assocLabelOptions, listAssociationLabels, objectLabelPair } from '@/lib/crm-assoc-labels';
import RecordColumns, { RecordAssociationSummary, RecordIdentity, RecordRecentCommunications } from '@/components/crm/RecordColumns';
import RecordCard from '@/components/crm/RecordCard';
import PropertySearch from '@/components/crm/PropertySearch';
import { COMPOSE_TYPES, layoutTabHref, parseLayoutTab, recentCommunications, type ComposeType } from '@/components/crm/recordLayout';
import { resolveRecordLayout } from '@/lib/crm-record-layout';
import { recordPropertySections, sectionCard } from '@/lib/crm-record-layout-shared';
import { customCardNodes, customTabPanels, placeRecordCards, type RecordCardNodes } from '@/components/crm/recordCardPlacement';

export const dynamic = 'force-dynamic';

/** Un registro de objeto propio no manda emails desde su timeline: las acciones rápidas son las demás. */
const OBJECT_QUICK: readonly ComposeType[] = COMPOSE_TYPES.filter((x) => x !== 'email');

/**
 * Ficha de un registro de objeto propio en tres columnas, como contactos,
 * empresas, deals y leads: propiedades a la izquierda, Resumen / Actividad en
 * el medio y contactos, empresas, deals, leads, tickets y otros registros
 * asociados a la derecha. El orden, las
 * tarjetas ocultas y las propiedades de "Acerca de" salen de la vista que el
 * admin armó para ese objeto (Ajustes › Datos › Ficha de registro).
 */
export default async function ObjectRecordPage(props: {
  params: Promise<{ locale: string; slug: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ locale, slug, id }, sp] = await Promise.all([props.params, props.searchParams]);
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm' });
  const object = await getObjectBySlug(user.id, slug);
  if (!object) notFound();
  const scope = await sessionScope(user);
  const record = await getRecord(user.id, id);
  if (!record || record.object_id !== object.id || !canSeeOwner(scope, record.owner_id, user.id)) notFound();

  const base = `/app/crm/objects/${object.slug}/${record.id}`;
  const entity = objectEntity(object.id) as `obj:${string}`;
  const primaryLabel = object.primary_label || t('objects.defaultPrimary');
  const viewer = sessionFieldViewer(user);
  const db = getDb();
  // La ficha carga todo de una vez: las tres columnas están a la vista juntas.
  const chatReader = await sessionChatReader(user, locale);
  const labelPair = objectLabelPair(object.id);
  const [owners, access, recordLayout, rawTimeline, links, contactRows, companyRows, dealRows, leadRows, ticketRows, objectLabels] = await Promise.all([
    ownerOptions(user),
    fieldAccessFor(viewer, entity),
    // La ficha que arma el admin para este objeto: la de su equipo o la de por defecto, sin sus propiedades ocultas.
    resolveRecordLayout(viewer, entity),
    listTimeline(user.id, { objectRecordId: record.id, limit: 100, chatReader, ownerScope: scope }),
    recordLinks(user.id, record.id, scope),
    db
      .prepare(`SELECT id, first_name, last_name, email FROM crm_contacts WHERE user_id = ?${scopeAnd('crm_contacts', scope).sql} ORDER BY created_at DESC LIMIT 200`)
      .all(user.id, ...scopeAnd('crm_contacts', scope).args) as Promise<Array<{ id: string; first_name: string; last_name: string; email: string }>>,
    db
      .prepare(`SELECT id, name FROM crm_companies WHERE user_id = ?${scopeAnd('crm_companies', scope).sql} ORDER BY name COLLATE NOCASE LIMIT 300`)
      .all(user.id, ...scopeAnd('crm_companies', scope).args) as Promise<Array<{ id: string; name: string }>>,
    db
      .prepare(`SELECT id, name FROM crm_deals WHERE user_id = ?${scopeAnd('crm_deals', scope).sql} ORDER BY created_at DESC LIMIT 200`)
      .all(user.id, ...scopeAnd('crm_deals', scope).args) as Promise<Array<{ id: string; name: string }>>,
    db
      .prepare(`SELECT id, name FROM crm_leads WHERE user_id = ?${scopeAnd('crm_leads', scope).sql} ORDER BY created_at DESC LIMIT 200`)
      .all(user.id, ...scopeAnd('crm_leads', scope).args) as Promise<Array<{ id: string; name: string }>>,
    db
      .prepare(`SELECT id, name FROM crm_tickets WHERE user_id = ?${scopeAnd('crm_tickets', scope).sql} ORDER BY created_at DESC LIMIT 200`)
      .all(user.id, ...scopeAnd('crm_tickets', scope).args) as Promise<Array<{ id: string; name: string }>>,
    // Las etiquetas de asociación de este objeto (Ajustes › Datos), como los labels de HubSpot.
    listAssociationLabels(user.id, labelPair),
  ]);
  const tab = parseLayoutTab(sp.tab, recordLayout.tabs[0], recordLayout.customTabs.map((x) => x.id));
  const ownerLabel = owners.find((o) => o.value === (record.owner_id ?? user.id))?.label ?? '—';
  const custom = parseCustom(redactCustomJson(record.custom, access.hidden));
  const customFields = customPropFields(access.visible, custom, { yes: t('common.yes'), no: t('common.no'), locale, owners, timeZone: await getUserTimeZone() });
  const contactName = (c: { first_name: string; last_name: string; email: string }) => [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email;
  // Cada tarjeta de asociados elige las etiquetas del vínculo (si el objeto tiene alguna).
  const labelOptions = assocLabelOptions(labelPair, objectLabels, () => '', 'name');
  const labelProps = (kind: 'contact' | 'company' | 'deal' | 'lead' | 'ticket') =>
    labelOptions.length ? { labelOptions, onSetLabel: setObjectLinkLabels.bind(null, record.id, kind) } : {};

  const actions = (
    <RecordMoreMenu
      items={[
        {
          key: 'delete',
          label: t('objects.recordDeleteButton'),
          title: t('objects.recordDeleteTitle'),
          tone: 'danger',
          content: (
            <DangerDelete
              bare
              endpoint={`/api/crm/records/${record.id}`}
              confirmToken={record.name}
              redirectTo={`/app/crm/objects/${object.slug}`}
              title={t('objects.recordDeleteTitle')}
              desc={t('objects.recordDeleteDesc')}
              buttonLabel={t('objects.recordDeleteButton')}
              confirmLabel={t('record.confirmType', { token: record.name })}
              errorLabel={t('errors.generic')}
            />
          ),
        },
      ]}
    />
  );

  // ---------- Izquierda: propiedades, editables en línea ----------
  const fields: PropField[] = [
    { key: 'name', label: primaryLabel, type: 'text', value: record.name },
    { key: 'ownerId', label: t('objects.owner'), type: 'select', value: record.owner_id ?? user.id, options: owners },
    // Record ID (como HubSpot): solo lectura.
    { key: 'recordId', label: t('recordId.label'), type: 'text', value: record.id, readOnly: true },
    ...customFields,
  ];
  const restSections: Array<PropSection & { id: string }> = [
    { id: 'ownership', title: t('objects.ownershipSection'), keys: ['ownerId', 'recordId'] },
    // Una tarjeta por grupo de propiedades (Ajustes › Datos); las sin grupo, en la de siempre.
    ...customFieldSections(access.visible, customFields, t('objects.customSection')),
  ];
  const sections = recordPropertySections(entity, recordLayout.about, restSections, {
    about: t('objects.aboutSection'),
    more: t('recordLayout.moreSection'),
  });
  const fieldByKey = new Map(fields.map((f) => [f.key, f]));
  const cards: Record<string, ReactNode[]> = {};
  const put = (card: string, node: ReactNode) => (cards[card] ??= []).push(node);
  for (const s of sections) {
    const sectionFields = s.id === 'about' ? s.keys.map((k) => fieldByKey.get(k)).filter((f): f is PropField => !!f) : fields.filter((f) => s.keys.includes(f.key));
    if (!sectionFields.length) continue;
    put(
      sectionCard(s.id),
      <RecordCard key={s.id} id={`object.${s.id}`} label={s.title}>
        <PropertiesPanel endpoint={`/api/crm/records/${record.id}`} fields={sectionFields} custom={custom} />
      </RecordCard>,
    );
  }

  // ---------- Medio: Resumen y Actividad ----------
  // Sin la cola ni el recordatorio de las tareas (la cola puede ser privada de otra persona).
  const timeline = rawTimeline.map((a) => ({ ...a, queue_id: null, reminder_at: null, reminder_sent_at: null }));
  // Con los eventos que las apps escribieron en el registro por la API (lib/crm-app-events.ts).
  const items = await withRecordAppEvents(user.id, 'object_record', record.id, await withActivityFiles(timeline));
  // Próxima tarea abierta del registro (la de vencimiento más cercano).
  const open = timeline
    .filter((a) => a.type === 'task' && !a.done)
    .sort((a, b) => (a.due_at ?? '9999').localeCompare(b.due_at ?? '9999'))[0];
  const nextTaskBanner = <NextTaskBanner task={open ? { id: open.id, subject: open.subject, due_at: open.due_at } : null} locale={locale} />;
  const activityTypeLabels = Object.fromEntries(COMPOSE_TYPES.map((v) => [v, t(`enums.activityType.${v}`)]));
  const summary = customFields.slice(0, 6);
  const overviewCards: RecordCardNodes = {
    highlights: (
      <section className="rec-overview-block" data-testid="record-highlights">
        <h2 className="rec-overview-title">{t('record.highlights')}</h2>
        <dl className="record-facts">
          <div>
            <dt>{t('objects.owner')}</dt>
            <dd>{ownerLabel}</dd>
          </div>
          {summary.map((f) => (
            <div key={f.key}>
              <dt>{f.label}</dt>
              <dd>{f.display || (f.type === 'select' ? f.options?.find((o) => o.value === f.value)?.label : f.value) || '—'}</dd>
            </div>
          ))}
          <div>
            <dt>{t('leads.columns.created')}</dt>
            <dd>
              <LocalDate value={record.created_at} locale={locale} kind="date" />
            </dd>
          </div>
        </dl>
      </section>
    ),
    communications: (
      <RecordRecentCommunications
        items={recentCommunications(items)}
        locale={locale}
        title={t('record.recentCommunications')}
        emptyLabel={t('record.noCommunications')}
        moreLabel={t('record.seeAllActivity')}
        moreHref={layoutTabHref(base, 'activity')}
        typeLabels={activityTypeLabels}
      />
    ),
    summaryContacts: (
      <RecordAssociationSummary
        testId="record-summary-contacts"
        title={t('objects.assocContacts')}
        rows={links.contacts.map((c) => ({ id: c.id, name: contactName(c), href: `/app/crm/contacts/${c.id}`, meta: c.email || undefined }))}
        emptyLabel={t('objects.noContacts')}
        moreLabel={t('record.moreCount', { count: Math.max(links.contacts.length - 5, 0) })}
      />
    ),
    summaryCompanies: (
      <RecordAssociationSummary
        testId="record-summary-companies"
        title={t('objects.assocCompanies')}
        rows={links.companies.map((c) => ({ id: c.id, name: c.name, href: `/app/crm/companies/${c.id}`, meta: c.domain || undefined }))}
        emptyLabel={t('objects.noCompanies')}
        moreLabel={t('record.moreCount', { count: Math.max(links.companies.length - 5, 0) })}
      />
    ),
    summaryDeals: (
      <RecordAssociationSummary
        testId="record-summary-deals"
        title={t('objects.assocDeals')}
        rows={links.deals.map((d) => ({ id: d.id, name: d.name, href: `/app/crm/deals/${d.id}` }))}
        emptyLabel={t('objects.noDeals')}
        moreLabel={t('record.moreCount', { count: Math.max(links.deals.length - 5, 0) })}
      />
    ),
  };
  const overview = (
    <>
      {nextTaskBanner}
      {placeRecordCards(recordLayout.overview, overviewCards)}
    </>
  );
  const activity = (
    <>
      {nextTaskBanner}
      <Timeline
        recordType="objectRecord"
        recordId={record.id}
        items={items}
        emptyLabel={t('objects.emptyTimeline')}
        mentionables={owners.map((o) => ({ id: o.value, name: o.label, email: o.email }))}
        locale={locale}
        currentPersonId={user.actingUser?.id ?? user.id}
      />
    </>
  );

  // ---------- Derecha: contactos, empresas, deals, leads, tickets y otros registros asociados ----------
  const rightCards: RecordCardNodes = {
    contacts: (
      <RecordCard id="object.contacts" label={t('objects.assocContacts')} count={links.contacts.length} addLabel={t('record.cards.add')} addAlways>
        <AssociationPanel
          searchType="contact"
          records={links.contacts.map((c) => ({ id: c.id, name: contactName(c), href: `/app/crm/contacts/${c.id}`, meta: c.email || undefined, labels: c.labels }))}
          options={contactRows.filter((c) => !links.contacts.some((l) => l.id === c.id)).map((c) => ({ id: c.id, value: contactName(c) }))}
          onAssociate={linkObjectRecord.bind(null, record.id, 'contact')}
          onRemove={unlinkObjectRecord.bind(null, record.id, 'contact')}
          {...labelProps('contact')}
          addLabel={t('objects.pickContact')}
          emptyLabel={t('objects.noContacts')}
        />
      </RecordCard>
    ),
    companies: (
      <RecordCard id="object.companies" label={t('objects.assocCompanies')} count={links.companies.length} addLabel={t('record.cards.add')} addAlways>
        <AssociationPanel
          searchType="company"
          records={links.companies.map((c) => ({ id: c.id, name: c.name, href: `/app/crm/companies/${c.id}`, meta: c.domain || undefined, labels: c.labels }))}
          options={companyRows.filter((c) => !links.companies.some((l) => l.id === c.id)).map((c) => ({ id: c.id, value: c.name }))}
          onAssociate={linkObjectRecord.bind(null, record.id, 'company')}
          onRemove={unlinkObjectRecord.bind(null, record.id, 'company')}
          {...labelProps('company')}
          addLabel={t('objects.pickCompany')}
          emptyLabel={t('objects.noCompanies')}
        />
      </RecordCard>
    ),
    deals: (
      <RecordCard id="object.deals" label={t('objects.assocDeals')} count={links.deals.length} addLabel={t('record.cards.add')} addAlways>
        <AssociationPanel
          searchType="deal"
          records={links.deals.map((d) => ({ id: d.id, name: d.name, href: `/app/crm/deals/${d.id}`, labels: d.labels }))}
          options={dealRows.filter((d) => !links.deals.some((l) => l.id === d.id)).map((d) => ({ id: d.id, value: d.name }))}
          onAssociate={linkObjectRecord.bind(null, record.id, 'deal')}
          onRemove={unlinkObjectRecord.bind(null, record.id, 'deal')}
          {...labelProps('deal')}
          addLabel={t('objects.pickDeal')}
          emptyLabel={t('objects.noDeals')}
        />
      </RecordCard>
    ),
    leads: (
      <RecordCard id="object.leads" label={t('objects.assocLeads')} count={links.leads.length} addLabel={t('record.cards.add')} addAlways testId="object-assoc-leads">
        <AssociationPanel
          records={links.leads.map((l) => ({ id: l.id, name: l.name, href: `/app/crm/leads/${l.id}`, labels: l.labels }))}
          options={leadRows.filter((l) => !links.leads.some((x) => x.id === l.id)).map((l) => ({ id: l.id, value: l.name }))}
          onAssociate={linkObjectRecord.bind(null, record.id, 'lead')}
          onRemove={unlinkObjectRecord.bind(null, record.id, 'lead')}
          {...labelProps('lead')}
          addLabel={t('objects.pickLead')}
          emptyLabel={t('objects.noLeads')}
        />
      </RecordCard>
    ),
    tickets: (
      <RecordCard id="object.tickets" label={t('objects.assocTickets')} count={links.tickets.length} addLabel={t('record.cards.add')} addAlways testId="object-assoc-tickets">
        <AssociationPanel
          records={links.tickets.map((x) => ({ id: x.id, name: x.name, href: `/app/crm/tickets/${x.id}`, labels: x.labels }))}
          options={ticketRows.filter((x) => !links.tickets.some((y) => y.id === x.id)).map((x) => ({ id: x.id, value: x.name }))}
          onAssociate={linkObjectRecord.bind(null, record.id, 'ticket')}
          onRemove={unlinkObjectRecord.bind(null, record.id, 'ticket')}
          {...labelProps('ticket')}
          addLabel={t('objects.pickTicket')}
          emptyLabel={t('objects.noTickets')}
        />
      </RecordCard>
    ),
    // Otros registros de objetos propios (de este objeto o de otro): una tarjeta por objeto.
    objects: <RelatedObjectRecords workspaceId={user.id} entity="record" entityId={record.id} scope={scope} locale={locale} />,
  };

  // Cada tarjeta en la columna y el orden de la vista; las ocultas no se dibujan.
  // Tarjetas armadas por el admin (de propiedades: los reportes propios no conocen los objetos propios).
  Object.assign(
    rightCards,
    customCardNodes(recordLayout, {
      prefix: 'object',
      endpoint: `/api/crm/records/${record.id}`,
      record: { entity, id: record.id },
      fieldByKey,
      custom,
      locale,
      baseCurrency: 'USD',
      emptyLabel: t('recordLayout.customCardEmpty'),
    }),
  );
  const allCards: RecordCardNodes = { ...cards, ...rightCards };

  return (
    <RecordColumns
      tab={tab}
      base={base}
      back={{ href: `/app/crm/objects/${object.slug}`, label: object.plural }}
      actions={actions}
      identity={
        <RecordIdentity
          name={record.name}
          title={<RecordTitle name={record.name} endpoint={`/api/crm/records/${record.id}`} />}
          quick={OBJECT_QUICK}
          keyLine={
            <>
              <span className="badge">{object.singular}</span>
              <span>{ownerLabel}</span>
            </>
          }
        />
      }
      about={
        <PropertySearch>
          {placeRecordCards(recordLayout.left, allCards)}
          {customFields.length === 0 && <p className="ui-help">{t('objects.noProperties')}</p>}
        </PropertySearch>
      }
      aboutLabel={t('record.layoutTabs.properties')}
      overview={overview}
      activity={activity}
      right={placeRecordCards(recordLayout.right, allCards)}
      rightLabel={t('record.layoutTabs.related')}
      middleTabs={recordLayout.tabs}
      // Pestañas propias de la vista: tarjetas del Resumen y de la columna derecha, en su orden.
      customTabs={customTabPanels(recordLayout.customTabs, { ...overviewCards, ...rightCards }, t('recordLayout.customTabEmpty'))}
    />
  );
}
