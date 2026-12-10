import { notFound } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import { requireUser } from '@/lib/session';
import { parseListFilter } from '@/lib/crm';
import { optionHelpersFor } from '@/lib/crm-property-options';
import { listForViewer } from '@/lib/crm-list-access';
import { listFolders } from '@/lib/crm-list-folders';
import CrmIcon from '@/components/crm/CrmIcon';
import { folderPath } from '@/components/crm/listFolders';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import { sessionScope } from '@/lib/crm-visibility';
import DynamicListFilter from '@/components/crm/DynamicListFilter';
import { listFieldsFor } from '@/components/crm/listFieldsData';
import { formatDate } from '@/lib/utils';
import ListMembers, { type MemberRow } from '@/components/crm/ListMembers';
import { crmTranslations } from '@/lib/crm-property-labels';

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
  const { list, members, memberCount } = detail;
  // La carpeta de la lista (con su ruta si es una subcarpeta): se ve en la cabecera y "volver" abre esa carpeta.
  const allFolders = list.folder_id ? (await listFolders(user.id)).map((f) => ({ id: f.id, name: f.name, parentId: f.parent_id })) : [];
  const folder = allFolders.find((f) => f.id === list.folder_id) ?? null;
  const folderLabel = folder ? folderPath(allFolders, folder.id).map((f) => f.name).join(' / ') : '';
  const listsHref = folder ? `/app/crm/lists?folder=${encodeURIComponent(folder.id)}` : '/app/crm/lists';

  const crmOpts = await optionHelpersFor(user.id, t);
  const lifecycleLabel = (v: string): string => crmOpts.label('lifecycle', v);

  const memberRows: MemberRow[] = members.map((c) => ({
    id: c.id,
    name: [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email,
    email: c.email,
    company: c.company_private ? t('common.privateRecord') : c.company_name ?? '',
    lifecycle: c.lifecycle_stage,
    lifecycleLabel: lifecycleLabel(c.lifecycle_stage),
    created: formatDate(c.created_at, locale),
  }));

  const head = (
    <thead>
      <tr>
        <th scope="col">{t('contacts.table.name')}</th>
        <th scope="col">{t('contacts.table.email')}</th>
        <th scope="col">{t('contacts.table.company')}</th>
        <th scope="col">{t('contacts.table.lifecycle')}</th>
        <th scope="col">{t('contacts.table.created')}</th>
      </tr>
    </thead>
  );

  return (
    <div className="ui-page crm-list-page">
      <PageHeader
        back={{ href: listsHref, label: t('record.back.lists') }}
        title={list.name}
        description={
          <span className="record-meta">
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
        <DynamicListFilter listId={list.id} name={list.name} filter={parseListFilter(list.filter)} fields={await listFieldsFor(user, locale, list.id)} />
      )}

      {list.kind === 'static' ? (
        <ListMembers listId={list.id} members={memberRows} />
      ) : memberRows.length === 0 ? (
        <EmptyState title={t('record.empty.dynamicListTitle')} body={t('record.empty.dynamicListBody')} />
      ) : (
        <div className="table-wrap">
          <table className="table crm-table">
            <caption className="sr-only">{t('lists.membersTitle')}</caption>
            {head}
            <tbody>
              {memberRows.map((m) => (
                <tr key={m.id}>
                  <td>
                    <Link href={`/app/crm/contacts/${m.id}`} className="cell-name">
                      {m.name}
                    </Link>
                  </td>
                  <td className="muted cell-email">{m.email || '—'}</td>
                  <td className="muted">{m.company || '—'}</td>
                  <td>
                    <span className={`badge stage-${m.lifecycle}`}>{m.lifecycleLabel}</span>
                  </td>
                  <td className="num muted cell-date">{m.created}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
