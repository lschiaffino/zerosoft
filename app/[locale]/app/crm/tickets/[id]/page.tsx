import { getEmailSettings, listEmailTemplates, listTicketEmailThreads, mergeTimelineWithThreads } from '@/lib/crm-email';
import { aiEnabled } from '@/lib/ai';
import { getTranslations } from 'next-intl/server';
import { getUserTimeZone } from '@/lib/user-tz';
import { notFound } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { isWorkspaceAdmin, requireUser } from '@/lib/session';
import { listRecordEnrollments } from '@/lib/crm-workflows';
import RecordWorkflows from '@/components/crm/RecordWorkflows';
import { canSeeOwner, scopeAnd, sessionScope } from '@/lib/crm-visibility';
import { sessionChatReader } from '@/lib/crm-chat-privacy';
import { getDb } from '@/lib/db';
import { ensureTicketPipelines, getTicket } from '@/lib/crm-tickets';
import { listTimeline, parseCustom } from '@/lib/crm';
import { fieldAccessFor, redactCustomJson, sessionFieldViewer } from '@/lib/crm-field-perms';
import { ownerOptions } from '@/lib/crm-owners';
import { listRecordFiles, toView, withActivityFiles } from '@/lib/crm-files';
import { withRecordAppEvents } from '@/lib/crm-app-events';
import FilesPanel from '@/components/crm/FilesPanel';
import LocalDate from '@/components/ui/LocalDate';
import RecordMoreMenu from '@/components/crm/RecordMoreMenu';
import RecordTitle from '@/components/crm/RecordTitle';
import DangerDelete from '@/components/crm/DangerDelete';
import Timeline from '@/components/crm/Timeline';
import { listTicketContacts, TICKET_CONTACTS_MAX } from '@/lib/crm-ticket-contacts';
import { listTicketCompanies, TICKET_COMPANIES_MAX } from '@/lib/crm-ticket-companies';
import { assocRoomLeft } from '@/lib/crm-assoc-limits';
import NextTaskBanner from '@/components/crm/NextTaskBanner';
import PropertiesPanel from '@/components/crm/PropertiesPanel';
import AssociationPanel from '@/components/crm/AssociationPanel';
import { LeadStagePath } from '@/components/crm/LeadActions';
import { customFieldSections, customPropFields } from '@/components/crm/customPropFields';
import {
  addTicketCompanyAction,
  addTicketContactAction,
  clearTicketDeal,
  primaryTicketCompanyAction,
  primaryTicketContactAction,
  removeTicketCompanyAction,
  removeTicketContactAction,
  setTicketDeal,
} from '@/components/crm/ticketServerActions';
import PrivateRecord from '@/components/crm/PrivateRecord';
import RecordColumns, { RecordIdentity, RecordRecentCommunications } from '@/components/crm/RecordColumns';
import RecordCard from '@/components/crm/RecordCard';
import RelatedObjectRecords from '@/components/crm/RelatedObjectRecords';
import PropertySearch from '@/components/crm/PropertySearch';
import { COMPOSE_TYPES, layoutTabHref, parseCompose, parseLayoutTab, recentCommunications, type ComposeType } from '@/components/crm/recordLayout';
import { ticketPropFields } from '@/components/crm/ticketFields';
import { recordWriteAccess, sessionViewer } from '@/lib/crm-record-access';
import { lockFields } from '@/lib/crm-record-access-shared';
import { firstResponses, getTicketSlaPolicy, SLA_GOALS, ticketSla, worstSlaStatus } from '@/lib/crm-ticket-sla';
import TicketSlaStatus from '@/components/crm/TicketSlaStatus';

export const dynamic = 'force-dynamic';

/** Un ticket sin un contacto con dirección no tiene a quién escribirle: las acciones rápidas son las demás. */
const TICKET_QUICK: readonly ComposeType[] = COMPOSE_TYPES.filter((x) => x !== 'email');

/**
 * Ficha de un ticket en tres columnas, como leads y negocios: propiedades a
 * la izquierda, Resumen / Actividad en el medio (con el camino de etapas
 * arriba) y contacto, empresa, negocio y registros de objetos propios a la
 * derecha.
 */
export default async function TicketPage(props: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ locale, id }, sp] = await Promise.all([props.params, props.searchParams]);
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm' });
  const scope = await sessionScope(user);
  const ticket = await getTicket(user.id, id, scope);
  if (!ticket || !canSeeOwner(scope, ticket.owner_id, user.id)) notFound();

  const base = `/app/crm/tickets/${ticket.id}`;
  const endpoint = `/api/crm/tickets/${ticket.id}`;
  const viewer = sessionFieldViewer(user);
  const db = getDb();
  const chatReader = await sessionChatReader(user, locale);
  const [pipelines, owners, access, rawTimeline, contacts, companies, timeZone, writeAccess, ticketContacts, ticketFiles, ticketCompanies, emailTemplates, emailSettings, slaPolicy, responses] = await Promise.all([
    ensureTicketPipelines(user.id),
    ownerOptions(user),
    fieldAccessFor(viewer, 'tickets'),
    listTimeline(user.id, { ticketId: ticket.id, limit: 100, chatReader, ownerScope: scope }),
    db
      .prepare(`SELECT id, first_name, last_name, email FROM crm_contacts WHERE user_id = ?${scopeAnd('crm_contacts', scope).sql} ORDER BY created_at DESC LIMIT 200`)
      .all(user.id, ...scopeAnd('crm_contacts', scope).args) as Promise<Array<{ id: string; first_name: string; last_name: string; email: string }>>,
    db
      .prepare(`SELECT id, name FROM crm_companies WHERE user_id = ?${scopeAnd('crm_companies', scope).sql} ORDER BY name COLLATE NOCASE LIMIT 300`)
      .all(user.id, ...scopeAnd('crm_companies', scope).args) as Promise<Array<{ id: string; name: string }>>,
    getUserTimeZone(),
    // Ve el ticket; editarlo y borrarlo dependen de los niveles de Acceso (lib/crm-record-access.ts).
    recordWriteAccess(sessionViewer(user), 'ticket', ticket.id),
    // Todos los contactos del ticket (el principal y los demás), solo los que la persona ve.
    listTicketContacts(user.id, ticket.id, scope ?? undefined),
    // Los archivos del ticket (los que el email del ticket adjunta).
    listRecordFiles(user.id, 'ticket', ticket.id),
    // Todas las empresas del ticket (la principal y las demás), solo las que la persona ve.
    listTicketCompanies(user.id, ticket.id, scope ?? undefined),
    // Plantillas, snippets y el seguimiento de aperturas: el composer de email del ticket los usa como el de un contacto.
    listEmailTemplates(user.id),
    getEmailSettings(user.id),
    // SLAs por prioridad (Ajustes › Ventas) y la primera respuesta del ticket.
    getTicketSlaPolicy(user.id),
    firstResponses(user.id, [ticket.id]),
  ]);
  const sla = ticketSla({ ...ticket, first_response_at: responses.get(ticket.id) ?? null }, slaPolicy, Date.now());
  const slaWorst = worstSlaStatus(sla);
  // Email desde el ticket: a su contacto principal si tiene dirección, o al primero que la tenga. Sin ninguno, no hay Email.
  const emailContact = ticketContacts.contacts.find((c) => c.primary && c.email) ?? ticketContacts.contacts.find((c) => c.email);
  const ticketEmail = emailContact?.email ?? '';
  const tab = parseLayoutTab(sp.tab, 'overview');
  const ownerLabel = owners.find((o) => o.value === (ticket.owner_id ?? user.id))?.label ?? '—';
  // Las etapas del pipeline del ticket (el camino y el selector de etapa); el pipeline se cambia aparte.
  const pipeline = pipelines.find((p) => p.id === ticket.pipeline_id) ?? pipelines[0];
  const stages = pipeline?.stages ?? [];
  const stage = stages.find((s) => s.id === ticket.stage_id);
  const kind = stage?.kind ?? 'open';
  const stageOptions = stages.map((s) => ({ value: s.id, label: s.name }));
  const pipelineOptions = pipelines.map((p) => ({ value: p.id, label: p.name }));
  const priorityLabel = ticket.priority ? t(`tickets.priority.${ticket.priority}` as 'tickets.priority.low') : '';
  const sourceLabel = ticket.source ? t(`tickets.source.${ticket.source}` as 'tickets.source.email') : '';

  const actions = writeAccess.delete ? (
    <RecordMoreMenu
      items={[
        {
          key: 'delete',
          label: t('tickets.deleteButton'),
          title: t('tickets.deleteTitle'),
          tone: 'danger',
          content: (
            <DangerDelete
              bare
              endpoint={endpoint}
              confirmToken={ticket.name}
              redirectTo="/app/crm/tickets"
              title={t('tickets.deleteTitle')}
              desc={t('tickets.deleteDesc')}
              buttonLabel={t('trash.moveButton')}
              confirmLabel={t('record.confirmType', { token: ticket.name })}
              errorLabel={t('errors.generic')}
            />
          ),
        },
      ]}
    />
  ) : null;

  const contactLink = ticket.contact_id ? (
    <Link href={`/app/crm/contacts/${ticket.contact_id}`}>{ticket.contact_name ?? ticket.contact_email}</Link>
  ) : ticket.contact_private ? (
    <PrivateRecord label={t('common.privateRecord')} />
  ) : null;
  const companyLink = ticket.company_id ? (
    <Link href={`/app/crm/companies/${ticket.company_id}`}>{ticket.company_name}</Link>
  ) : ticket.company_private ? (
    <PrivateRecord label={t('common.privateRecord')} />
  ) : null;
  const dealLink = ticket.deal_id ? (
    <Link href={`/app/crm/deals/${ticket.deal_id}`}>{ticket.deal_name}</Link>
  ) : ticket.deal_private ? (
    <PrivateRecord label={t('common.privateRecord')} />
  ) : null;

  // ---------- Izquierda: propiedades, editables en línea ----------
  const custom = parseCustom(redactCustomJson(ticket.custom, access.hidden));
  const lockNote = t('recordAccess.readOnlyNote');
  const customFields = lockFields(writeAccess.edit, lockNote, customPropFields(access.visible, custom, { yes: t('common.yes'), no: t('common.no'), locale, owners, timeZone }));
  const fields = lockFields(writeAccess.edit, lockNote, ticketPropFields(ticket, { t, pipelines: pipelineOptions, stages: stageOptions, owners, workspaceId: user.id, locale, timeZone }));
  const about = fields.filter((f) => ['name', 'description', 'pipelineId', 'stageId', 'priority', 'source'].includes(f.key));
  const ownership = fields.filter((f) => ['ownerId', 'createdAt', 'closedAt', 'recordId'].includes(f.key));
  const customSections = customFieldSections(access.visible, customFields, t('tickets.customSection'));
  const left = (
    <PropertySearch>
      <RecordCard id="ticket.about" label={t('tickets.aboutSection')}>
        <PropertiesPanel endpoint={endpoint} fields={about} custom={custom} />
      </RecordCard>
      <RecordCard id="ticket.ownership" label={t('tickets.ownershipSection')}>
        <PropertiesPanel endpoint={endpoint} fields={ownership} custom={custom} />
      </RecordCard>
      {customSections.map((s) => (
        <RecordCard key={s.id} id={`ticket.${s.id}`} label={s.title}>
          <PropertiesPanel endpoint={endpoint} fields={customFields.filter((f) => s.keys.includes(f.key))} custom={custom} />
        </RecordCard>
      ))}
    </PropertySearch>
  );

  // ---------- Medio: Resumen y Actividad ----------
  // Sin la cola ni el recordatorio de las tareas (la cola puede ser privada de otra persona).
  const timeline = rawTimeline.map((a) => ({ ...a, queue_id: null, reminder_at: null, reminder_sent_at: null }));
  // Los emails mandados desde el ticket salen como hilo (con lo que respondió el contacto y el botón Responder), no
  // como una tarjeta suelta por email. Solo los emails que la persona ve.
  const emailThreads = await listTicketEmailThreads(
    user.id,
    timeline.filter((a) => a.type === 'email').map((a) => a.id),
    scope ?? undefined,
    user.actingUser?.id ?? user.id,
  );
  // Con los eventos que las apps escribieron en el ticket por la API (lib/crm-app-events.ts).
  const items = await withRecordAppEvents(user.id, 'ticket', ticket.id, mergeTimelineWithThreads(await withActivityFiles(timeline), emailThreads));
  const open = timeline
    .filter((a) => a.type === 'task' && !a.done)
    .sort((a, b) => (a.due_at ?? '9999').localeCompare(b.due_at ?? '9999'))[0];
  const nextTaskBanner = <NextTaskBanner task={open ? { id: open.id, subject: open.subject, due_at: open.due_at } : null} locale={locale} />;
  const activityTypeLabels = Object.fromEntries(COMPOSE_TYPES.map((v) => [v, t(`enums.activityType.${v}`)]));
  const overview = (
    <>
      {nextTaskBanner}
      <section className="rec-overview-block" data-testid="record-highlights">
        <h2 className="rec-overview-title">{t('record.highlights')}</h2>
        <dl className="record-facts">
          {pipelines.length > 1 && (
            <div>
              <dt>{t('tickets.form.pipeline')}</dt>
              <dd data-testid="ticket-pipeline-fact">{pipeline?.name ?? '—'}</dd>
            </div>
          )}
          <div>
            <dt>{t('tickets.form.stage')}</dt>
            <dd>{stage?.name ?? '—'}</dd>
          </div>
          <div>
            <dt>{t('tickets.form.priority')}</dt>
            <dd>{priorityLabel || '—'}</dd>
          </div>
          <div>
            <dt>{t('tickets.columns.owner')}</dt>
            <dd>{ownerLabel}</dd>
          </div>
          <div>
            <dt>{t('tickets.form.source')}</dt>
            <dd>{sourceLabel || '—'}</dd>
          </div>
          <div>
            <dt>{t('tickets.form.contact')}</dt>
            <dd>{contactLink ?? t('tickets.none')}</dd>
          </div>
          <div>
            <dt>{t('tickets.form.company')}</dt>
            <dd>{companyLink ?? t('tickets.none')}</dd>
          </div>
          <div>
            <dt>{t('tickets.columns.created')}</dt>
            <dd>
              <LocalDate value={ticket.created_at} locale={locale} kind="date" />
            </dd>
          </div>
          <div>
            <dt>{t('tickets.columns.closed')}</dt>
            <dd>{ticket.closed_at ? <LocalDate value={ticket.closed_at} locale={locale} kind="date" /> : '—'}</dd>
          </div>
          {SLA_GOALS.map((g) => {
            const s = sla[g];
            return s ? (
              <div key={g}>
                <dt>{t(`ticketSla.goal.${g}`)}</dt>
                <dd data-testid={`ticket-sla-${g}`} data-sla={s.status}>
                  <TicketSlaStatus state={s} locale={locale} label={t(`ticketSla.status.${s.status}`)} dueLabel={t('ticketSla.due')} />
                </dd>
              </div>
            ) : null;
          })}
        </dl>
        {ticket.description && (
          <p className="ticket-description" data-testid="ticket-description">
            {ticket.description}
          </p>
        )}
      </section>
      <RecordRecentCommunications
        items={recentCommunications(items)}
        locale={locale}
        title={t('record.recentCommunications')}
        emptyLabel={t('record.noCommunications')}
        moreLabel={t('record.seeAllActivity')}
        moreHref={layoutTabHref(base, 'activity')}
        typeLabels={activityTypeLabels}
      />
    </>
  );
  const activity = (
    <>
      {nextTaskBanner}
      <Timeline
        recordType="ticket"
        recordId={ticket.id}
        items={items}
        emptyLabel={t('tickets.emptyTimeline')}
        defaultEmail={ticketEmail}
        compose={parseCompose(sp.compose)}
        mentionables={owners.map((o) => ({ id: o.value, name: o.label, email: o.email }))}
        locale={locale}
        currentPersonId={user.actingUser?.id ?? user.id}
        // Plantillas, snippets, borrador con IA y seguimiento, con las variables del contacto al que se le escribe.
        emailTools={
          emailContact
            ? {
                templates: emailTemplates.map((x) => ({
                  id: x.id,
                  kind: x.kind,
                  name: x.name,
                  subject: x.subject,
                  body: x.body,
                  bodyFormat: x.body_format === 'md' ? ('md' as const) : ('text' as const),
                })),
                aiEnabled: aiEnabled(),
                trackingDefault: emailSettings.trackingEnabled,
                contactId: emailContact.id,
                ...(ticket.deal_id ? { dealId: ticket.deal_id } : {}),
              }
            : undefined
        }
      />
    </>
  );

  // Workflows de tickets en los que entró (como la tarjeta de contactos, empresas y deals).
  const workflowEnrollments = await listRecordEnrollments(user.id, 'ticket', ticket.id, 20, viewer);

  // ---------- Derecha: contacto, empresa, negocio y registros de objetos propios del ticket ----------
  const contactName = (c: { first_name: string; last_name: string; email: string }) => [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email;
  // Sin permiso de edición no se agregan asociados (quitar también lo rechaza el servidor).
  // Un ticket lleva varios contactos (como en HubSpot): se puede seguir agregando mientras haya permiso de edición.
  // También lleno si llegó al límite por par de Ajustes › Datos (lib/crm-assoc-limits.ts).
  const [contactRoom, companyRoom] = await Promise.all([assocRoomLeft(user.id, 'ticket', ticket.id, 'contact'), assocRoomLeft(user.id, 'ticket', ticket.id, 'company')]);
  const contactFull = !writeAccess.edit || ticketContacts.contacts.length + ticketContacts.hidden >= TICKET_CONTACTS_MAX || contactRoom === 0;
  const companyFull = !writeAccess.edit || ticketCompanies.companies.length + ticketCompanies.hidden >= TICKET_COMPANIES_MAX || companyRoom === 0;
  const dealFull = !writeAccess.edit || !!ticket.deal_id || !!ticket.deal_private;
  const right = (
    <>
      <RecordCard id="ticket.contact" label={t('tickets.form.contact')} count={ticketContacts.contacts.length + ticketContacts.hidden}>
        <AssociationPanel
          searchType={contactFull ? undefined : 'contact'}
          records={ticketContacts.contacts.map((c) => ({
            id: c.id,
            name: c.name,
            href: `/app/crm/contacts/${c.id}`,
            meta: c.email && c.email !== c.name ? c.email : undefined,
            // Con un solo contacto no hace falta decir cuál es el principal.
            ...(ticketContacts.contacts.length > 1 ? { primary: c.primary } : {}),
          }))}
          options={contactFull ? [] : contacts.filter((c) => !ticketContacts.contacts.some((x) => x.id === c.id)).map((c) => ({ id: c.id, value: contactName(c) }))}
          exclude={ticketContacts.contacts.map((c) => c.id)}
          onAssociate={addTicketContactAction.bind(null, ticket.id)}
          onRemove={removeTicketContactAction.bind(null, ticket.id)}
          onSetPrimary={writeAccess.edit ? primaryTicketContactAction.bind(null, ticket.id) : undefined}
          addLabel={t('assoc.pickContact')}
          emptyLabel={ticketContacts.hidden ? t('common.privateRecord') : t('tickets.none')}
          full={contactFull}
          testId="ticket-assoc-contact"
        />
        {ticketContacts.hidden > 0 && ticketContacts.contacts.length > 0 && (
          <p className="muted assoc-hidden" data-testid="ticket-contacts-hidden">
            {t('tickets.hiddenContacts', { count: ticketContacts.hidden })}
          </p>
        )}
      </RecordCard>
      <RecordCard id="ticket.company" label={t('tickets.form.company')} count={ticketCompanies.companies.length + ticketCompanies.hidden}>
        <AssociationPanel
          searchType={companyFull ? undefined : 'company'}
          records={ticketCompanies.companies.map((c) => ({
            id: c.id,
            name: c.name,
            href: `/app/crm/companies/${c.id}`,
            meta: c.domain && c.domain !== c.name ? c.domain : undefined,
            // Con una sola empresa no hace falta decir cuál es la principal.
            ...(ticketCompanies.companies.length > 1 ? { primary: c.primary } : {}),
          }))}
          options={companyFull ? [] : companies.filter((c) => !ticketCompanies.companies.some((x) => x.id === c.id)).map((c) => ({ id: c.id, value: c.name }))}
          exclude={ticketCompanies.companies.map((c) => c.id)}
          onAssociate={addTicketCompanyAction.bind(null, ticket.id)}
          onRemove={removeTicketCompanyAction.bind(null, ticket.id)}
          onSetPrimary={writeAccess.edit ? primaryTicketCompanyAction.bind(null, ticket.id) : undefined}
          addLabel={t('objects.pickCompany')}
          emptyLabel={ticketCompanies.hidden ? t('common.privateRecord') : t('tickets.none')}
          full={companyFull}
          testId="ticket-assoc-company"
        />
        {ticketCompanies.hidden > 0 && ticketCompanies.companies.length > 0 && (
          <p className="muted assoc-hidden" data-testid="ticket-companies-hidden">
            {t('tickets.hiddenCompanies', { count: ticketCompanies.hidden })}
          </p>
        )}
      </RecordCard>
      <RecordCard id="ticket.deal" label={t('tickets.form.deal')} count={ticket.deal_id ? 1 : 0}>
        <AssociationPanel
          searchType={dealFull ? undefined : 'deal'}
          records={ticket.deal_id ? [{ id: ticket.deal_id, name: ticket.deal_name ?? '', href: `/app/crm/deals/${ticket.deal_id}` }] : []}
          options={[]}
          onAssociate={setTicketDeal.bind(null, ticket.id)}
          onRemove={clearTicketDeal.bind(null, ticket.id)}
          addLabel={t('tickets.pickDeal')}
          emptyLabel={ticket.deal_private ? t('common.privateRecord') : t('tickets.none')}
          full={dealFull}
          testId="ticket-assoc-deal"
        />
      </RecordCard>
      {/* Registros de objetos propios asociados al ticket: una tarjeta por objeto, como en el lead. */}
      <RelatedObjectRecords workspaceId={user.id} entity="ticket" entityId={ticket.id} scope={scope} locale={locale} readOnly={!writeAccess.edit} />
      <RecordCard id="ticket.files" label={t('files.title')} count={ticketFiles.length}>
        <FilesPanel endpoint={`${endpoint}/files`} files={ticketFiles.map(toView)} readOnly={!writeAccess.edit} />
      </RecordCard>
      <RecordCard id="ticket.workflows" label={t('workflows.recordCard.title')} count={workflowEnrollments.length}>
        <RecordWorkflows enrollments={workflowEnrollments} canEdit={isWorkspaceAdmin(user)} />
      </RecordCard>
    </>
  );

  return (
    <RecordColumns
      tab={tab}
      base={base}
      back={{ href: '/app/crm/tickets', label: t('tickets.back') }}
      actions={actions}
      identity={
        <RecordIdentity
          name={ticket.name}
          title={<RecordTitle name={ticket.name} endpoint={endpoint} readOnly={!writeAccess.edit} />}
          quick={ticketEmail ? COMPOSE_TYPES : TICKET_QUICK}
          keyLine={
            <>
              <span className={`badge ticket-kind-${kind}`} data-testid="ticket-stage-badge">
                {stage?.name ?? '—'}
              </span>
              {priorityLabel && <span className={`ticket-priority priority-${ticket.priority}`}>{priorityLabel}</span>}
              {(slaWorst === 'overdue' || slaWorst === 'due_soon') && (
                <span className={`ticket-sla-flag sla-${slaWorst}`} data-testid="ticket-sla-flag" data-sla={slaWorst}>
                  {t(`ticketSla.flag.${slaWorst}`)}
                </span>
              )}
              {contactLink}
              {companyLink}
              {dealLink}
              <span>{ownerLabel}</span>
            </>
          }
        />
      }
      lead={
        <LeadStagePath
          key={pipeline?.id}
          leadId={ticket.id}
          stages={stages.map((s) => ({ id: s.id, name: s.name, kind: s.kind }))}
          current={ticket.stage_id}
          endpoint="/api/crm/tickets"
          label={t('tickets.stagePath')}
          locked={!writeAccess.edit}
        />
      }
      about={left}
      aboutLabel={t('record.layoutTabs.properties')}
      overview={overview}
      activity={activity}
      right={right}
      rightLabel={t('record.layoutTabs.related')}
    />
  );
}
