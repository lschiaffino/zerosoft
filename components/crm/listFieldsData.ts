import type { SessionUser } from '@/lib/session';
import { listsForViewer } from '@/lib/crm-list-access';
import { listTags } from '@/lib/crm-tags';
import { sessionScope } from '@/lib/crm-visibility';
import { fieldAccessFor, sessionFieldViewer } from '@/lib/crm-field-perms';
import { ownerOptions } from '@/lib/crm-owners';
import { optionHelpersFor } from '@/lib/crm-property-options';
import { crmTranslations } from '@/lib/crm-property-labels';
import { listRuleFields, type RuleField } from './listRuleFields';

/**
 * Campos del filtro de listas dinámicas para la persona (server): sus owners,
 * tags y listas estáticas, y solo los campos propios que puede ver.
 */
export async function listFieldsFor(user: SessionUser, locale: string, exceptListId?: string): Promise<RuleField[]> {
  const scope = await sessionScope(user);
  const [t, owners, tags, lists, access] = await Promise.all([
    // Con los nombres propios de las propiedades de fábrica (Ajustes › Datos).
    crmTranslations(locale, user.id),
    ownerOptions(user),
    listTags(user.id, undefined, scope),
    listsForViewer(sessionFieldViewer(user), scope),
    fieldAccessFor(sessionFieldViewer(user), 'contacts'),
  ]);
  return listRuleFields({
    t: (k) => t(k),
    options: await optionHelpersFor(user.id, t),
    owners,
    tags: tags.map((x) => ({ value: x.id, label: x.name })),
    staticLists: lists.filter((l) => l.kind === 'static' && l.id !== exceptListId).map((l) => ({ value: l.id, label: l.name })),
    customDefs: access.visible,
  });
}
