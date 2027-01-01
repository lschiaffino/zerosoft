import { listPipelinesWithStages } from './crm';
import { listsForViewer } from './crm-list-access';
import { isCoreListEntity, listEntityOf } from './crm-list-shared';
import { sessionFieldViewer } from './crm-field-perms';
import { sessionScope } from './crm-visibility';
import { listSequences } from './crm-sequences';
import { listForms } from './crm-forms';
import { listScores } from './crm-scoring';
import { listFlows } from './flow';
import { listMembers } from './teams';
import { ensureTicketPipelines } from './crm-tickets';
import { listLeadStages } from './crm-leads';
import { listObjects } from './crm-objects';
import type { SessionUser } from './session';
import { workspaceTeamId } from './workspace';

/** Todo lo que el editor de workflows necesita para sus selects, en paralelo. */
export async function loadWorkflowEditorData(user: SessionUser) {
  const [allLists, sequences, forms, flows, pipelines, members, scores, ticketPipelines, customObjects, leadStages] = await Promise.all([
    // Las listas y sus conteos como los ve la persona: las acciones de lista son de contactos (y de tickets o
    // leads en sus workflows) y los filtros de inscripción miran listas de contactos, empresas, deals, tickets o leads.
    sessionScope(user).then((scope) => listsForViewer(sessionFieldViewer(user), scope)),
    listSequences(user.id),
    listForms(user.id),
    listFlows(user.id),
    listPipelinesWithStages(user.id),
    workspaceTeamId(user) ? listMembers(workspaceTeamId(user)!) : Promise.resolve([{ user_id: user.id, email: user.email, name: user.name ?? null }]),
    listScores(user.id),
    // Pipelines de tickets (acción "Crear un ticket"); los de fábrica se crean si faltan.
    ensureTicketPipelines(user.id),
    // Objetos propios (acción "Crear un registro").
    listObjects(user.id),
    // Etapas de leads (disparador "Etapa del lead cambiada").
    listLeadStages(user.id),
  ]);
  return {
    lists: allLists.filter((l) => listEntityOf(l) === 'contacts'),
    // Las de tickets y leads también: filtros, si/si no y acciones de lista de sus workflows.
    filterLists: allLists.flatMap((l) => {
      const entity = listEntityOf(l);
      return isCoreListEntity(entity) || entity === 'tickets' || entity === 'leads' ? [{ id: l.id, name: l.name, entity, kind: l.kind === 'dynamic' ? ('dynamic' as const) : ('static' as const) }] : [];
    }),
    sequences: sequences.filter((s) => !s.archived).map((s) => ({ id: s.id, name: s.name })),
    forms: forms.map((f) => ({ id: f.id, name: f.name })),
    flows: flows.map((f) => ({ id: f.id, name: f.name })),
    pipelines: pipelines.map((p) => ({ id: p.id, name: p.name, stages: p.stages.map((s) => ({ id: s.id, name: s.name })) })),
    owners: members.map((m) => ({ id: m.user_id, label: m.name || m.email })),
    scores: scores.map((s) => ({ id: s.id, name: s.name, isPrimary: s.isPrimary })),
    ticketPipelines: ticketPipelines.map((p) => ({ id: p.id, name: p.name, stages: p.stages.map((s) => ({ id: s.id, name: s.name })) })),
    customObjects: customObjects.map((o) => ({ id: o.id, name: o.singular })),
    leadStages: leadStages.map((s) => ({ id: s.id, name: s.name })),
  };
}
