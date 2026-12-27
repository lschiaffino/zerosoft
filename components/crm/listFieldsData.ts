import type { SessionUser } from '@/lib/session';
import { listsForViewer } from '@/lib/crm-list-access';
import { listTags } from '@/lib/crm-tags';
import { sessionScope } from '@/lib/crm-visibility';
import { fieldAccessFor, sessionFieldViewer } from '@/lib/crm-field-perms';
import { ownerOptions } from '@/lib/crm-owners';
import { optionHelpersFor } from '@/lib/crm-property-options';
import { crmTranslations } from '@/lib/crm-property-labels';
import { listIndustries, listPipelinesWithStages } from '@/lib/crm';
import { listEntityOf, type ListEntity } from '@/lib/crm-list-shared';
import { listTicketPipelines } from '@/lib/crm-tickets';
import { CRM_TICKET_PRIORITIES } from '@/lib/crm-tickets-shared';
import { listLeadStages } from '@/lib/crm-leads';
import { companyRuleFields, dealRuleFields, leadRuleFields, listRuleFields, ticketRuleFields, type RuleField } from './listRuleFields';

/**
 * Campos del filtro de listas dinámicas para la persona (server), por objeto:
 * sus owners, tags y listas estáticas del mismo objeto, y solo los campos
 * propios que puede ver. Sin `only`, los cinco objetos (el formulario de
 * lista nueva deja elegir); con `only`, solo ese (el detalle de una lista).
 */
export async function listFieldsByEntity(
  user: SessionUser,
  locale: string,
  opts: { exceptListId?: string; only?: ListEntity } = {},
): Promise<Partial<Record<ListEntity, RuleField[]>>> {
  const scope = await sessionScope(user);
  const viewer = sessionFieldViewer(user);
  const want = (e: ListEntity) => !opts.only || opts.only === e;
  const [t, owners, tags, lists] = await Promise.all([
    // Con los nombres propios de las propiedades de fábrica (Ajustes › Datos).
    crmTranslations(locale, user.id),
    ownerOptions(user),
    listTags(user.id, undefined, scope),
    listsForViewer(viewer, scope),
  ]);
  const tr = (k: string) => t(k);
  const tagOptions = tags.map((x) => ({ value: x.id, label: x.name }));
  const staticOf = (e: ListEntity) =>
    lists.filter((l) => l.kind === 'static' && listEntityOf(l) === e && l.id !== opts.exceptListId).map((l) => ({ value: l.id, label: l.name }));
  const options = await optionHelpersFor(user.id, t);
  const out: Partial<Record<ListEntity, RuleField[]>> = {};
  if (want('contacts')) {
    out.contacts = listRuleFields({
      t: tr,
      options,
      owners,
      tags: tagOptions,
      staticLists: staticOf('contacts'),
      customDefs: (await fieldAccessFor(viewer, 'contacts')).visible,
    });
  }
  if (want('companies')) {
    out.companies = companyRuleFields({
      t: tr,
      owners,
      tags: tagOptions,
      staticLists: staticOf('companies'),
      customDefs: (await fieldAccessFor(viewer, 'companies')).visible,
      industries: (await listIndustries(user.id, scope)).map((x) => ({ value: x, label: x })),
      lifecycles: options.all('lifecycle'),
    });
  }
  if (want('deals')) {
    const pipelines = await listPipelinesWithStages(user.id, scope);
    const many = pipelines.length > 1;
    out.deals = dealRuleFields({
      t: tr,
      owners,
      tags: tagOptions,
      staticLists: staticOf('deals'),
      customDefs: (await fieldAccessFor(viewer, 'deals')).visible,
      pipelines: pipelines.map((p) => ({ value: p.id, label: p.name })),
      // Con varios pipelines, cada etapa lleva el nombre de su pipeline.
      stages: pipelines.flatMap((p) => p.stages.map((s) => ({ value: s.id, label: many ? `${p.name} › ${s.name}` : s.name }))),
      priorities: options.all('priority'),
    });
  }
  if (want('tickets')) {
    const pipelines = await listTicketPipelines(user.id);
    const many = pipelines.length > 1;
    out.tickets = ticketRuleFields({
      t: tr,
      owners,
      staticLists: staticOf('tickets'),
      customDefs: (await fieldAccessFor(viewer, 'tickets')).visible,
      pipelines: pipelines.map((p) => ({ value: p.id, label: p.name })),
      // Con varios pipelines, cada etapa lleva el nombre de su pipeline.
      stages: pipelines.flatMap((p) => p.stages.map((s) => ({ value: s.id, label: many ? `${p.name} › ${s.name}` : s.name }))),
      priorities: CRM_TICKET_PRIORITIES.map((v) => ({ value: v, label: tr(`tickets.priority.${v}`) })),
    });
  }
  if (want('leads')) {
    out.leads = leadRuleFields({
      t: tr,
      owners,
      staticLists: staticOf('leads'),
      customDefs: (await fieldAccessFor(viewer, 'leads')).visible,
      stages: (await listLeadStages(user.id)).map((s) => ({ value: s.id, label: s.name })),
    });
  }
  return out;
}

/** Campos del filtro de las listas dinámicas de contactos (como antes). */
export async function listFieldsFor(user: SessionUser, locale: string, exceptListId?: string): Promise<RuleField[]> {
  return (await listFieldsByEntity(user, locale, { exceptListId, only: 'contacts' })).contacts ?? [];
}
