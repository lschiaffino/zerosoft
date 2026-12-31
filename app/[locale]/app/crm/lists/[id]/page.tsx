import { notFound } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import PageHeader from '@/components/ui/PageHeader';
import { requireUser } from '@/lib/session';
import { listEntityOf, listKeyOf, listObjectIdOf, parseListFilter } from '@/lib/crm';
import { getObject } from '@/lib/crm-objects';
import { optionHelpersFor } from '@/lib/crm-property-options';
import { listForViewer } from '@/lib/crm-list-access';
import { listFolders } from '@/lib/crm-list-folders';
import CrmIcon from '@/components/crm/CrmIcon';
import { folderPath } from '@/components/crm/listFolders';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import { sessionScope } from '@/lib/crm-visibility';
import DynamicListFilter from '@/components/crm/DynamicListFilter';
import { listFieldsByEntity } from '@/components/crm/listFieldsData';
import { formatDate } from '@/lib/utils';
import { formatMoney } from '@/lib/crm-money';
import ListMembers, { type MemberColumn, type MemberRow } from '@/components/crm/ListMembers';
import { crmTranslations } from '@/lib/crm-property-labels';
import CrmLiveList from '@/components/crm/CrmLiveList';
import { CRM_TICKET_PRIORITIES } from '@/lib/crm-tickets-shared';

const isTicketPriority = (v: string): v is (typeof CRM_TICKET_PRIORITIES)[number] => (CRM_TICKET_PRIORITIES as readonly string[]).includes(v);

export const dynamic = 'force-dynamic';

interface ListDetailPageProps {
  params: Promise<{ locale: string; id: string }>;
}

export default async function ListDetailPage(props: ListDetailPageProps) {
  const params = await props.params;

  const {
    locale,
    id
  } = params;

  const user = await requireUser(locale);
  // Con los nombres propios de las propiedades de fábrica (Ajustes › Datos).
  const t = await crmTranslations(locale, user.id);

  // Una lista que filtra por un campo que la persona tiene oculto no se le muestra (lib/crm-list-access.ts).
  const detail = await listForViewer(sessionFieldViewer(user), id, await sessionScope(user));
  if (!detail) notFound();
  const { list, memberCount } = detail;
  const entity = listEntityOf(list);
  const key = listKeyOf(list);
  // Una lista de un objeto propio: el objeto (su nombre y la URL de sus registros).
  const objectId = listObjectIdOf(list);
  const object = objectId ? await getObject(user.id, objectId) : null;
  if (objectId && !object) notFound();
  // La carpeta de la lista (con su ruta si es una subcarpeta): se ve en la cabecera y "volver" abre esa carpeta.
  const allFolders = list.folder_id ? (await listFolders(user.id)).map((f) => ({ id: f.id, name: f.name, parentId: f.parent_id })) : [];
  const folder = allFolders.find((f) => f.id === list.folder_id) ?? null;
  const folderLabel = folder ? folderPath(allFolders, folder.id).map((f) => f.name).join(' / ') : '';
  const listsHref = folder ? `/app/crm/lists?folder=${encodeURIComponent(folder.id)}` : '/app/crm/lists';

  const crmOpts = await optionHelpersFor(user.id, t);
  const privateLabel = t('common.privateRecord');

  // Las columnas de la tabla del objeto de la lista (la primera es el nombre, con su link).
  let columns: MemberColumn[];
  let rows: MemberRow[];
  if (entity === 'companies') {
    columns = [
      { label: t('companies.table.name') },
      { label: t('companies.table.domain') },
      { label: t('companies.table.industry') },
      { label: t('companies.table.lifecycle') },
      { label: t('companies.table.contacts'), className: 'num' },
      { label: t('companies.table.created'), className: 'num cell-date' },
    ];
    rows = detail.companies.map((co) => ({
      id: co.id,
      name: co.name,
      href: `/app/crm/companies/${co.id}`,
      cells: [
        { text: co.domain ?? '', className: 'muted' },
        { text: co.industry ?? '', className: 'muted' },
        co.lifecycle_stage ? { text: crmOpts.label('lifecycle', co.lifecycle_stage), badge: `stage-${co.lifecycle_stage}` } : { text: '' },
        { text: String(co.contact_count ?? 0), className: 'num' },
        { text: formatDate(co.created_at, locale), className: 'num muted cell-date' },
      ],
    }));
  } else if (entity === 'deals') {
    columns = [
      { label: t('deals.table.name') },
      { label: t('deals.table.amount'), className: 'num' },
      { label: t('lists.pipeline') },
      { label: t('deals.table.stage') },
      { label: t('lists.company') },
      { label: t('deals.table.closeDate'), className: 'num cell-date' },
    ];
    rows = detail.deals.map((d) => ({
      id: d.id,
      name: d.name,
      href: `/app/crm/deals/${d.id}`,
      cells: [
        { text: d.amount ? formatMoney(d.amount, d.currency, locale) : '', className: 'num' },
        { text: d.pipeline_name ?? '', className: 'muted' },
        { text: d.stage_name ?? '' },
        { text: d.company_private ? privateLabel : (d.company_name ?? ''), className: 'muted' },
        { text: d.close_date ? formatDate(d.close_date, locale) : '', className: 'num muted cell-date' },
      ],
    }));
  } else if (entity === 'tickets') {
    columns = [
      { label: t('tickets.columns.name') },
      { label: t('tickets.columns.pipeline') },
      { label: t('tickets.columns.stage') },
      { label: t('tickets.columns.priority') },
      { label: t('tickets.columns.owner') },
      { label: t('tickets.columns.created'), className: 'num cell-date' },
    ];
    rows = detail.tickets.map((tk) => ({
      id: tk.id,
      name: tk.name,
      href: `/app/crm/tickets/${tk.id}`,
      cells: [
        { text: tk.pipeline_name ?? '', className: 'muted' },
        { text: tk.stage_name ?? '' },
        { text: isTicketPriority(tk.priority) ? t(`tickets.priority.${tk.priority}`) : '', className: 'muted' },
        { text: tk.owner_name ?? '', className: 'muted' },
        { text: formatDate(tk.created_at, locale), className: 'num muted cell-date' },
      ],
    }));
  } else if (entity === 'records' && object) {
    columns = [
      { label: object.primary_label || t('objects.defaultPrimary') },
      { label: t('objects.owner') },
      { label: t('objects.created'), className: 'num cell-date' },
    ];
    rows = detail.records.map((r) => ({
      id: r.id,
      name: r.name,
      href: `/app/crm/objects/${object.slug}/${r.id}`,
      cells: [
        { text: r.owner_name ?? '', className: 'muted' },
        { text: formatDate(r.created_at, locale), className: 'num muted cell-date' },
      ],
    }));
  } else if (entity === 'leads') {
    columns = [
      { label: t('leads.columns.name') },
      { label: t('leads.columns.stage') },
      { label: t('leads.columns.owner') },
      { label: t('leads.columns.created'), className: 'num cell-date' },
    ];
    rows = detail.leads.map((l) => ({
      id: l.id,
      name: l.name,
      href: `/app/crm/leads/${l.id}`,
      cells: [
        { text: l.stage_name ?? '' },
        { text: l.owner_name ?? '', className: 'muted' },
        { text: formatDate(l.created_at, locale), className: 'num muted cell-date' },
      ],
    }));
  } else {
    columns = [
      { label: t('contacts.table.name') },
      { label: t('contacts.table.email') },
      { label: t('contacts.table.company') },
      { label: t('contacts.table.lifecycle') },
      { label: t('contacts.table.created'), className: 'num cell-date' },
    ];
    rows = detail.members.map((c) => ({
      id: c.id,
      name: [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email,
      href: `/app/crm/contacts/${c.id}`,
      cells: [
        { text: c.email, className: 'muted cell-email' },
        { text: c.company_private ? privateLabel : (c.company_name ?? ''), className: 'muted' },
        { text: crmOpts.label('lifecycle', c.lifecycle_stage), badge: `stage-${c.lifecycle_stage}` },
        { text: formatDate(c.created_at, locale), className: 'num muted cell-date' },
      ],
    }));
  }

  const staticEmptyBody = {
    contacts: t('record.empty.staticListBody'),
    companies: t('lists.staticEmptyCompanies'),
    deals: t('lists.staticEmptyDeals'),
    tickets: t('lists.staticEmptyTickets'),
    leads: t('lists.staticEmptyLeads'),
    records: t('lists.staticEmptyRecords'),
  }[entity];

  return (
    <div className="ui-page crm-list-page">
      {/* En vivo: un compañero suma o saca miembros, o cambia uno que se ve, y la página se recarga sola. */}
      <CrmLiveList crmList={list.id} />
      <PageHeader
        back={{ href: listsHref, label: t('record.back.lists') }}
        title={list.name}
        description={
          <span className="record-meta">
            <span data-testid="list-detail-object" data-entity={entity}>{object ? object.plural : t(`lists.objects.${entity}`)}</span>
            <span className={`badge kind-${list.kind}`}>{t(`lists.${list.kind}`)}</span>
            {folder && (
              <Link href={listsHref} className="crm-lf-meta" data-testid="list-detail-folder" aria-label={`${t('lists.folderUi.folder')}: ${folderLabel}`}>
                <CrmIcon name="folder" />
                <span>{folderLabel}</span>
              </Link>
            )}
            <span>{t('lists.members', { count: memberCount })}</span>
            {list.kind === 'dynamic' && <span>{t('lists.dynamicNote')}</span>}
          </span>
        }
      />

      {list.kind === 'dynamic' && (
        <DynamicListFilter
          listId={list.id}
          name={list.name}
          entity={key}
          filter={parseListFilter(list.filter)}
          fields={(await listFieldsByEntity(user, locale, { exceptListId: list.id, only: key }))[key] ?? []}
        />
      )}

      <ListMembers
        listId={list.id}
        entity={entity}
        objectId={objectId}
        columns={columns}
        members={rows}
        editable={list.kind === 'static'}
        emptyTitle={list.kind === 'static' ? t('record.empty.staticListTitle') : t('record.empty.dynamicListTitle')}
        emptyBody={list.kind === 'static' ? staticEmptyBody : t('record.empty.dynamicListBody')}
      />
    </div>
  );
}
