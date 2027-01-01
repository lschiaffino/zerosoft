import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/lib/session';
import { listsForViewer } from '@/lib/crm-list-access';
import { listFolders } from '@/lib/crm-list-folders';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import { sessionScope } from '@/lib/crm-visibility';
import { formatDate } from '@/lib/utils';
import ListsIndex, { type ListRow } from '@/components/crm/ListsIndex';
import { listFieldsByEntity, listObjectChoices } from '@/components/crm/listFieldsData';

export const dynamic = 'force-dynamic';

export default async function ListsPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'crm' });
  const scope = await sessionScope(user);
  const [lists, fields, folders, objects] = await Promise.all([
    listsForViewer(sessionFieldViewer(user), scope),
    listFieldsByEntity(user, locale),
    listFolders(user.id),
    listObjectChoices(user),
  ]);
  const objectLabels = new Map<string, string>(objects.map((o) => [o.key, o.label]));

  const rows: ListRow[] = lists.map((l) => ({
    id: l.id,
    name: l.name,
    entity: l.entity,
    kind: l.kind,
    memberCount: l.memberCount,
    created: formatDate(l.created_at, locale),
    folderId: l.folder_id ?? null,
    objectLabel: objectLabels.get(l.entity),
  }));

  return (
    <div className="app-page">
      <ListsIndex
        title={t('lists.title')}
        rows={rows}
        folders={folders.map((f) => ({ id: f.id, name: f.name, parentId: f.parent_id }))}
        fields={fields}
        objects={objects}
      />
    </div>
  );
}
