import { getTranslations } from 'next-intl/server';
import { canExportCrm } from '@/lib/crm-export-access';
import ExportViewButton from '@/components/crm/ExportViewButton';
import { getUserTimeZone } from '@/lib/user-tz';
import { midSentence } from '@/lib/crm-object-text';
import { notFound } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { isWorkspaceAdmin, realUserId, requireUser } from '@/lib/session';
import { sessionScope } from '@/lib/crm-visibility';
import { listsForViewer } from '@/lib/crm-list-access';
import { getObjectBySlug, listRecords, objectEntity } from '@/lib/crm-objects';
import { countFilterRules, OWNER_ME, OWNER_UNASSIGNED, serializeFilterModel } from '@/lib/crm-filter-model';
import { assocLabelOptions, listAssociationLabels, objectLabelPair } from '@/lib/crm-assoc-labels';
import { parseCustom } from '@/lib/crm';
import { objectListFilterFor } from '@/lib/crm-filter-http';
import { optionHelpersFor } from '@/lib/crm-property-options';
import { fieldAccessFor, sessionFieldViewer } from '@/lib/crm-field-perms';
import { fieldOptions } from '@/lib/crm-custom-fields';
import { ownerOptions } from '@/lib/crm-owners';
import LocalDate from '@/components/ui/LocalDate';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import FormSection from '@/components/ui/FormSection';
import CrmPager from '@/components/crm/CrmPager';
import CrmLiveList from '@/components/crm/CrmLiveList';
import AdvancedFilters, { AdvancedFilterChips } from '@/components/crm/AdvancedFilters';
import { customFilterFields, filterFieldShapes, type AdvFilterField } from '@/components/crm/advancedFilterFields';
import { indexAssocFilters } from '@/components/crm/indexAssocFilters';
import ListToolbar from '@/components/crm/ListToolbar';
import ObjectRecordCreate from '@/components/crm/ObjectRecordCreate';
import { ObjectPreviewHost, ObjectRecordNameCell } from '@/components/crm/ObjectRecordsPreview';
import CustomFieldsPanel from '@/components/crm/CustomFieldsPanel';
import DangerDelete from '@/components/crm/DangerDelete';
import { ObjectDefinitionForm, ObjectImport } from '@/components/crm/ObjectSettings';
import { customCells } from '@/components/crm/customFieldViews';
import { listCustomFields } from '@/lib/crm';
import { customFieldUsage, listArchivedProperties } from '@/lib/crm-property-archive';

export const dynamic = 'force-dynamic';

const PAGE_SIZE = 25;
const SORTS = ['newest', 'oldest', 'name', 'name_desc'] as const;
type Sort = (typeof SORTS)[number];
/** Columnas de propiedades que se muestran en la tabla (el resto, en la ficha). */
const MAX_COLUMNS = 4;

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

/**
 * Lista de registros de un objeto propio: búsqueda, owner, orden, filtro
 * avanzado por propiedades y paginación. Un clic en el nombre abre la vista
 * previa lateral (ObjectRecordsPreview.tsx). Con ?settings=1 (admins) muestra la
 * definición del objeto, sus propiedades, el import CSV y el borrado.
 */
export default async function ObjectRecordsPage(props: {
  params: Promise<{ locale: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ locale, slug }, sp] = await Promise.all([props.params, props.searchParams]);
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm' });
  const object = await getObjectBySlug(user.id, slug);
  if (!object) notFound();
  const admin = isWorkspaceAdmin(user);
  const entity = objectEntity(object.id);
  const primaryLabel = object.primary_label || t('objects.defaultPrimary');
  const base = `/app/crm/objects/${object.slug}`;

  const q = one(sp.q) ?? '';
  const owner = one(sp.owner) ?? '';
  const sortParam = one(sp.sort) ?? 'newest';
  const sort: Sort = (SORTS as readonly string[]).includes(sortParam) ? (sortParam as Sort) : 'newest';
  const page = Number(one(sp.page) ?? '1') || 1;
  const rawFilters = one(sp.filters) ?? '';
  const settingsOpen = admin && one(sp.settings) === '1';

  const [access, owners, scope, labelRows, crmOpts, timeZone] = await Promise.all([
    fieldAccessFor(sessionFieldViewer(user), entity),
    ownerOptions(user),
    sessionScope(user),
    listAssociationLabels(user.id),
    optionHelpersFor(user.id, t),
    getUserTimeZone(),
  ]);
  // "Miembro de la lista": las listas estáticas de este objeto que la persona ve.
  const staticLists = (await listsForViewer(sessionFieldViewer(user), scope, 'records'))
    .filter((l) => l.kind === 'static' && l.entity === entity)
    .map((l) => ({ value: l.id, label: l.name }));
  // Las etiquetas de asociación: las de este objeto en todos sus vínculos y, con registros de otro objeto, también las de ese.
  const labelsOf = (objectId: string) => assocLabelOptions(objectLabelPair(objectId), labelRows, () => '');
  const ownLabels = labelsOf(object.id);
  const defs = access.visible;

  // Filtros avanzados, como en contactos, deals, tickets y leads: grupos, sus propiedades y las de sus asociados
  // (contactos, empresas, deals, leads, tickets y registros de cada objeto propio, con sus propiedades propias y
  // "Todos los registros asociados"). El filtro de la URL se valida contra lo que el panel ofrece.
  const ownGroup = t('filters.groupObject', { name: object.singular });
  const assoc = await indexAssocFilters({
    user,
    entity: 'records',
    t: (k, v) => t(k as 'objects.owner', v),
    owners,
    options: crmOpts,
    scope,
    labels: { kinds: ownLabels, objectLabels: (id) => (id === object.id ? ownLabels : [...ownLabels, ...labelsOf(id)]) },
  });
  const filterFields: AdvFilterField[] = [
    { key: 'name', label: primaryLabel, type: 'text', group: ownGroup },
    {
      key: 'owner',
      label: t('objects.owner'),
      type: 'select',
      group: ownGroup,
      options: [{ value: OWNER_ME, label: t('filters.me') }, { value: OWNER_UNASSIGNED, label: t('filters.unassigned') }, ...owners],
    },
    { key: 'created', label: t('objects.created'), type: 'date', group: ownGroup },
    { key: 'updated', label: t('filters.field.updated'), type: 'date', group: ownGroup },
    ...customFilterFields(defs, owners, t('filters.groupCustom')),
    ...(staticLists.length
      ? [{ key: 'list', label: t('listFilters.fields.list'), type: 'select' as const, group: t('filters.groupActivity'), options: staticLists, ops: ['is', 'isnot'] }]
      : []),
    ...assoc.fields,
  ];
  const advanced = await objectListFilterFor(sessionFieldViewer(user), object.id, rawFilters, {
    viewerId: realUserId(user),
    timeZone,
    scope,
    shapes: filterFieldShapes(filterFields),
  });
  const filterModel = advanced.model;
  const advancedCount = countFilterRules(filterModel);
  const filtersParam = advancedCount ? serializeFilterModel(filterModel) : '';
  const { rows, total } = await listRecords(user.id, object.id, {
    q: q || undefined,
    owner: owner || undefined,
    filters: advanced.filters,
    customTypes: advanced.customTypes,
    filterEnv: advanced.filterEnv,
    ownerScope: scope,
    sort,
    page,
    pageSize: PAGE_SIZE,
  });
  const pages = Math.max(Math.ceil(total / PAGE_SIZE), 1);
  const query: Record<string, string> = Object.fromEntries(
    Object.entries({ q, owner, sort: sort === 'newest' ? '' : sort, filters: filtersParam }).filter(([, v]) => v),
  );
  const hasFilters = !!(q || owner || advancedCount);

  const cellCtx = { locale, yes: t('common.yes'), no: t('common.no'), users: new Map(owners.map((o) => [o.value, o.label])), timeZone };
  const columns = defs.slice(0, MAX_COLUMNS);
  const createFields = defs
    .filter((d) => d.access === 'edit')
    .map((d) => ({
      name: d.name,
      label: d.label,
      type: d.type,
      options: fieldOptions(d),
      ...(d.type === 'user' ? { choices: owners } : {}),
    }));

  const createButton = (variant: 'primary' | 'empty') => (
    <ObjectRecordCreate
      objectId={object.id}
      singular={object.singular}
      primaryLabel={primaryLabel}
      owners={owners}
      defaultOwner={realUserId(user)}
      fields={createFields}
      variant={variant}
    />
  );

  let settings: React.ReactNode = null;
  if (settingsOpen) {
    const allFields = await listCustomFields(user.id, entity);
    // Ajustes del objeto: solo admins (settingsOpen), que ven el uso y el archivo de propiedades.
    const [fieldUsage, archivedFields] = await Promise.all([
      customFieldUsage(user.id, allFields),
      listArchivedProperties(user.id).then((rows) => rows.filter((r) => r.entity === entity)),
    ]);
    settings = (
      <div role="region" className="obj-settings" aria-label={t('objects.settingsTitle', { plural: object.plural })} data-testid="object-settings">
        <FormSection title={t('objects.settingsTitle', { plural: object.plural })} description={object.description || undefined}>
          <ObjectDefinitionForm
            object={{
              id: object.id,
              singular: object.singular,
              plural: object.plural,
              primaryLabel: object.primary_label,
              description: object.description,
            }}
          />
        </FormSection>
        <FormSection title={t('objects.propertiesTitle')} description={t('objects.propertiesDesc', { singular: object.singular })}>
          <CustomFieldsPanel
            initialFields={allFields}
            entities={[{ value: entity, label: object.plural }]}
            canArchive={admin}
            usage={fieldUsage}
            archived={archivedFields}
          />
        </FormSection>
        <FormSection title={t('objects.import.title')}>
          <ObjectImport
            objectId={object.id}
            primaryLabel={primaryLabel}
            properties={allFields.map((f) => ({ name: f.name, label: f.label }))}
          />
        </FormSection>
        <FormSection title={t('objects.deleteTitle')}>
          <DangerDelete
            bare
            endpoint={`/api/crm/objects/${object.id}`}
            confirmToken={object.plural}
            redirectTo="/app/crm/objects"
            title={t('objects.deleteTitle')}
            desc={t('objects.deleteDesc')}
            buttonLabel={t('objects.deleteButton')}
            confirmLabel={t('record.confirmType', { token: object.plural })}
            errorLabel={t('errors.generic')}
          />
        </FormSection>
      </div>
    );
  }

  return (
    <div className="app-page ui-page crm-objects-page">
      <PageHeader
        back={{ href: '/app/crm/objects', label: t('objects.back') }}
        title={object.plural}
        description={object.description || undefined}
        actions={
          <>
            {admin && (
              <Link
                href={settingsOpen ? base : `${base}?settings=1`}
                className="btn btn-secondary btn-sm"
                aria-expanded={settingsOpen}
              >
                {t('objects.settings')}
              </Link>
            )}
            {createButton('primary')}
          </>
        }
      />

      {settings}
      {/* En vivo: un compañero crea, cambia o borra un registro que esta persona ve (también con la lista vacía). */}
      <CrmLiveList object={object.id} ids={rows.map((r) => r.id)} />

      <div className="leads-bar crm-objects-bar">
        <ListToolbar
          searchLabel={t('objects.search', { plural: midSentence(object.plural, locale) })}
          q={q}
          query={query}
          selects={[
            {
              param: 'owner',
              label: t('objects.owner'),
              value: owner,
              options: [{ value: '', label: t('objects.allOwners') }, ...owners],
            },
            {
              param: 'sort',
              label: t('common.sortBy'),
              value: sort === 'newest' ? '' : sort,
              options: [
                { value: '', label: t('objects.sortNewest') },
                { value: 'oldest', label: t('objects.sortOldest') },
                { value: 'name', label: t('objects.sortName') },
                { value: 'name_desc', label: t('objects.sortNameDesc') },
              ],
            },
          ]}
        />
        <AdvancedFilters fields={filterFields} model={filterModel} baseQuery={query} />
        {canExportCrm(user) && <ExportViewButton entity={`obj:${object.id}`} />}
      </div>
      <AdvancedFilterChips fields={filterFields} model={filterModel} baseQuery={query} />

      {rows.length === 0 ? (
        hasFilters ? (
          <EmptyState
            title={t('objects.noMatchTitle')}
            body={t('objects.noMatchBody')}
            action={{ label: t('objects.clearFilters'), href: base }}
          />
        ) : (
          <EmptyState
            title={t('objects.emptyRecordsTitle', { plural: midSentence(object.plural, locale) })}
            body={t('objects.emptyRecordsBody')}
            action={createButton('empty')}
          />
        )
      ) : (
        <ObjectPreviewHost
          ids={rows.map((r) => r.id)}
          object={{ id: object.id, slug: object.slug, singular: object.singular, primaryLabel: object.primary_label }}
          locale={locale}
          owners={owners}
        >
          <div className="table-wrap table-stack">
            <table className="table crm-table" data-testid="object-records">
              <caption className="sr-only">{object.plural}</caption>
              <thead>
                <tr>
                  <th scope="col">{primaryLabel}</th>
                  {columns.map((c) => (
                    <th key={c.id} scope="col" className={`hide-sm${c.type === 'number' || c.type === 'currency' ? ' num' : ''}`}>
                      {c.label}
                    </th>
                  ))}
                  <th scope="col" className="hide-sm">
                    {t('objects.owner')}
                  </th>
                  <th scope="col" className="num cell-date">
                    {t('objects.created')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const cells = customCells(columns, parseCustom(r.custom), cellCtx);
                  return (
                    <tr key={r.id}>
                      <ObjectRecordNameCell id={r.id} href={`${base}/${r.id}`} name={r.name} />
                      {columns.map((c) => {
                        const cell = cells[`custom:${c.name}`];
                        return (
                          <td key={c.id} data-label={c.label} className={`muted hide-sm${c.type === 'number' || c.type === 'currency' ? ' num' : ''}`}>
                            {cell ? (
                              cell.href ? (
                                <a href={cell.href} target="_blank" rel="noreferrer">
                                  {cell.text}
                                </a>
                              ) : (
                                cell.text
                              )
                            ) : (
                              '—'
                            )}
                          </td>
                        );
                      })}
                      <td className="muted" data-label={t('objects.owner')}>{cellCtx.users.get(r.owner_id ?? user.id) ?? r.owner_name ?? '—'}</td>
                      <td className="num muted cell-date" data-label={t('objects.created')}><LocalDate value={r.created_at} locale={locale} kind="date" /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <CrmPager pathname={base} query={query} page={Math.min(page, pages)} pages={pages} total={total} locale={locale} />
        </ObjectPreviewHost>
      )}
    </div>
  );
}
