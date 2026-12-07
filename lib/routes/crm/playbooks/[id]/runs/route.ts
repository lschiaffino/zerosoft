import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin, realUserId } from '@/lib/session';
import { sessionScope } from '@/lib/crm-visibility';
import { listPlaybookRuns, runPlaybook, runsForViewer } from '@/lib/crm-playbooks';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import { playbookRunSchema } from '@/lib/crm-playbooks-schema';
import { sessionDealLocked } from '@/lib/crm-stage-lock';
import { catchRef, crmError, CrmRefError, guardRecord, invalidBody, notFound, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** Usos del playbook (los más nuevos primero). */
export async function GET(_req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const rows = await listPlaybookRuns(user.id, { playbookId: id });
  return NextResponse.json({ rows: await runsForViewer(sessionFieldViewer(user), await sessionScope(user), rows) });
}

/** Usar el playbook en un registro: respuestas a propiedades y el uso al timeline. */
export async function POST(req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = playbookRunSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const hidden = await guardRecord(user.id, parsed.data.entity, parsed.data.entityId, await sessionScope(user));
  if (hidden) return hidden;
  const actor = user.actingUser ?? user;
  // Un deal en una etapa que la persona no puede editar: las respuestas no escriben sus propiedades.
  const recordLocked = parsed.data.entity === 'deal' && (await sessionDealLocked(user, parsed.data.entityId));
  const result = await catchRef(
    runPlaybook(user.id, id, parsed.data, { id: realUserId(user), email: actor.email }, undefined, sessionFieldViewer(user), {
      recordLocked,
      // Una respuesta que cambia el lifecycle cumple sus reglas (lib/crm-object-rules.ts).
      lifecycleRules: !isWorkspaceAdmin(user),
    }),
  );
  if (result instanceof CrmRefError) return crmError(400, result.code);
  if (!result.ok) {
    if (result.reason === 'stage_locked') return crmError(403, 'stage_locked');
    if (result.reason === 'lifecycle_rule_skip' || result.reason === 'lifecycle_rule_backward') return crmError(409, result.reason);
    return result.reason === 'wrong_entity' ? crmError(400, 'wrong_entity') : notFound();
  }
  return NextResponse.json({ run: result.run, activityId: result.activityId, updated: result.updated }, { status: 201 });
}
