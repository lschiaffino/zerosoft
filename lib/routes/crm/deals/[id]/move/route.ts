import { NextRequest, NextResponse } from 'next/server';
import { guardWrite, sessionViewer } from '@/lib/crm-record-access';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { workspaceTeamId } from '@/lib/workspace';
import { getDb, type CrmStageRow } from '@/lib/db';
import { dealMissingForStage, dealPipelineRuleViolation, dealStageLocked, getDeal } from '@/lib/crm';
import { describeMissing, moveDealWithFields, splitMissingForViewer } from '@/lib/crm-stage-move';
import { checkApproval, getApproval } from '@/lib/crm-approvals';
import { dealMoveSchema } from '@/lib/crm-schema';
import { catchRef, crmError, CrmRefError, invalidBody, notFound, unauthorized, guardRecord } from '@/lib/crm-http';
import { sessionScope } from '@/lib/crm-visibility';
import { fieldAccessFor, guardRecordCustomWrite, redactRow, sessionFieldViewer } from '@/lib/crm-field-perms';

import { listMembers } from '@/lib/teams';
import { notifyFollowers } from '@/lib/crm-follows';
import { requestLocale } from '@/lib/request-locale';
import { logRecordEdit } from '@/lib/crm-audit';
import type { SessionUser } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function peopleOptions(user: SessionUser): Promise<Array<{ value: string; label: string }>> {
  const members = workspaceTeamId(user)
    ? await listMembers(workspaceTeamId(user)!)
    : [{ user_id: user.id, email: user.email, name: user.name ?? null }];
  return members.map((m) => ({ value: m.user_id, label: m.name || m.email }));
}

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const scope = await sessionScope(user);
  const hidden = await guardRecord(user.id, 'deal', params.id, scope);
  if (hidden) return hidden;
  // Lo ve pero no lo puede editar (CRM › Ajustes › Acceso): 403.
  const denied = await guardWrite(sessionViewer(user), 'edit', 'deal', params.id);
  if (denied) return denied;

  const body: unknown = await req.json().catch(() => null);
  const parsed = dealMoveSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);

  const { stageId, lostReason } = parsed.data;

  // Permisos por campo: las propiedades que completa la etapa pasan por las mismas reglas que el PATCH.
  const fieldViewer = sessionFieldViewer(user);
  const { hidden: hiddenFields, restricted } = await fieldAccessFor(fieldViewer, 'deals');
  // Lo que pide la etapa y la persona no puede completar (un campo oculto o de solo lectura) no se le
  // pregunta: la UI avisa que lo tiene que completar un admin, sin nombrar los ocultos.
  const forViewer = (keys: string[]) => splitMissingForViewer(keys, restricted);
  let payload = parsed.data;
  if (payload.fields?.custom) {
    const fp = await guardRecordCustomWrite(fieldViewer, 'deal', params.id, payload.fields.custom);
    if (!fp.ok) return crmError(403, 'field_readonly');
    payload = { ...payload, fields: { ...payload.fields, custom: fp.custom } };
  }

  const detail = await getDeal(user.id, params.id);
  if (!detail) return notFound();

  // El stage destino tiene que pertenecer al pipeline del deal.
  const stage = (await getDb()
    .prepare('SELECT * FROM crm_stages WHERE id = ? AND pipeline_id = ?')
    .get(stageId, detail.deal.pipeline_id)) as CrmStageRow | undefined;
  if (!stage) return crmError(400, 'invalid_stage');

  // Reglas del pipeline (no saltear etapas, no volver atrás): las cumplen las personas sin rol de admin.
  const pipelineRules = !isWorkspaceAdmin(user);
  // "Limitar quién edita deals en estas etapas": ni sacar el deal de una etapa cerrada para la persona ni llevarlo a una.
  const locked = pipelineRules && (await dealStageLocked(detail.deal, user.actingUser?.id ?? user.id, stageId));
  const ruleBlock = locked ? 'stage_locked' : pipelineRules ? await dealPipelineRuleViolation(detail.deal, stageId) : null;

  // Pregunta previa de la UI (p. ej. antes del diálogo de ganado): qué pediría
  // la etapa, sin mover. Responde 200 para que el caso esperado no sea un error.
  if (parsed.data.dryRun) {
    if (ruleBlock) return NextResponse.json({ stage: stage.name, closeDate: detail.deal.close_date ?? null, approval: null, adminRequired: false, missing: [], blocked: ruleBlock });
    const { fillable: missing, adminRequired } =
      detail.deal.stage_id === stageId ? { fillable: [], adminRequired: false } : forViewer(await dealMissingForStage(user.id, detail.deal, stage));
    const check = detail.deal.stage_id === stageId ? null : await checkApproval(user.id, detail.deal, stageId, user.actingUser?.id ?? user.id);
    let approval: Record<string, unknown> | null = null;
    if (check?.needed) {
      const people = await peopleOptions(user);
      const name = (pid: string) => people.find((p) => p.value === pid)?.label ?? '';
      const pending = check.pending ? await getApproval(user.id, check.pending.id) : null;
      approval = {
        stage: stage.name,
        stageId: stage.id,
        approvers: check.approverIds.map((pid) => ({ id: pid, name: name(pid) })),
        pending: pending
          ? { id: pending.id, created_at: pending.created_at, requested_by: pending.requested_by, requested_by_name: name(pending.requested_by ?? ''), note: pending.note }
          : null,
      };
    }
    return NextResponse.json({
      stage: stage.name,
      closeDate: detail.deal.close_date ?? null,
      approval,
      adminRequired,
      missing: missing.length
        ? await describeMissing(user.id, missing, missing.includes('ownerId') || missing.some((k) => k.startsWith('custom:')) ? await peopleOptions(user) : [])
        : [],
    });
  }

  if (ruleBlock) return crmError(ruleBlock === 'stage_locked' ? 403 : 409, ruleBlock);

  // Cerrar como perdido exige motivo (en el payload o ya cargado en el deal).
  if (stage.is_lost && lostReason === undefined && !detail.deal.lost_reason) {
    return crmError(400, 'missing_lost_reason');
  }

  const result = await catchRef(
    moveDealWithFields(user.id, params.id, payload, user.actingUser?.email ?? user.email, user.actingUser?.id ?? user.id, { pipelineRules }),
  );
  if (result instanceof CrmRefError) return crmError(400, result.code);
  if (!result.ok) {
    if (result.reason === 'missing_required') {
      // La etapa pide propiedades: la UI abre el diálogo para completarlas.
      const { fillable, adminRequired } = forViewer(result.missing);
      return NextResponse.json(
        {
          error: 'missing_required',
          stage: stage.name,
          adminRequired,
          missing: await describeMissing(user.id, fillable, await peopleOptions(user)),
        },
        { status: 422 },
      );
    }
    if (result.reason === 'approval_required') {
      // La etapa pide aprobación: la UI ofrece pedirla (o muestra el pedido abierto).
      const people = await peopleOptions(user);
      const name = (id: string) => people.find((p) => p.value === id)?.label ?? '';
      const pending = result.pendingId ? await getApproval(user.id, result.pendingId) : null;
      return NextResponse.json(
        {
          error: 'approval_required',
          stage: stage.name,
          stageId: stage.id,
          approvers: result.approverIds.map((id) => ({ id, name: name(id) })),
          pending: pending
            ? { id: pending.id, created_at: pending.created_at, requested_by: pending.requested_by, requested_by_name: name(pending.requested_by ?? ''), note: pending.note }
            : null,
        },
        { status: 409 },
      );
    }
    if (result.reason === 'pipeline_rule') return crmError(409, result.violation);
    return result.reason === 'not_found' ? notFound() : crmError(400, 'invalid_stage');
  }
  // Registro de auditoría: la etapa y lo que la etapa pidió completar, si cambiaron.
  await logRecordEdit(user, 'deal', detail.deal, result.deal, ['stageId', 'lostReason', ...Object.keys(payload.fields ?? {})], req.headers);
  // Quienes siguen el deal: aviso del cambio de etapa (no a quien lo movió).
  if (detail.deal.stage_id !== stageId) {
    await notifyFollowers({
      workspaceId: user.id,
      actor: user.actingUser ?? user,
      event: { kind: 'stage', record: { entity: 'deal', id: params.id }, stageName: stage.name },
      locale: requestLocale(req.cookies.get('NEXT_LOCALE')?.value, req.headers.get('accept-language')),
    }).catch(() => null);
  }
  return NextResponse.json(redactRow(result.deal, hiddenFields));
}
