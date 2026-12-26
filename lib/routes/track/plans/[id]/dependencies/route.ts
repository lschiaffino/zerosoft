import { NextRequest, NextResponse } from 'next/server';
import { planningContext, readJson } from '@/lib/track-planning-http';
import { getAccessiblePlan } from '@/lib/track-plans';
import { addPlanDependency, listPlanDependencies, removePlanDependency, setPlanDependencyAnchors, type PlanDependencyError } from '@/lib/track-plan-dependencies';
import { planDependencySchema } from '@/lib/track-planning-schema';
import { invalidBody, notFound, trackError, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

function depError(error: PlanDependencyError) {
  return error === 'not_found' ? notFound() : trackError(error === 'exists' ? 409 : 400, error);
}

/** Dependencias del project (como Linear): los projects que lo bloquean y los que bloquea, con sus anclas y el conflicto de fechas de cada una. */
export async function GET(_req: NextRequest, props: Props) {
  const { id } = await props.params;
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  const plan = await getAccessiblePlan(id, ctx.scope);
  if (!plan) return notFound();
  return NextResponse.json(await listPlanDependencies(plan, ctx.scope));
}

/**
 * Suma una dependencia: `type` blocked_by (el otro bloquea a este) o blocking
 * (este bloquea al otro). Sin ciclos. Opcional, anclada a un milestone de cada
 * punta: `blockerMilestoneId` (del que bloquea) y `blockedMilestoneId` (del bloqueado).
 */
export async function POST(req: NextRequest, props: Props) {
  const { id } = await props.params;
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  const parsed = planDependencySchema.safeParse(await readJson(req));
  if (!parsed.success) return invalidBody(parsed.error);
  const { otherId, type, blockerMilestoneId, blockedMilestoneId } = parsed.data;
  const res = await addPlanDependency(ctx.scope, ctx.actorId, id, otherId, type, { blockerMilestoneId, blockedMilestoneId });
  if (!res.ok) return depError(res.error);
  const plan = await getAccessiblePlan(id, ctx.scope);
  if (!plan) return notFound();
  return NextResponse.json(await listPlanDependencies(plan, ctx.scope), { status: 201 });
}

/**
 * Cambia las anclas de una dependencia que ya existe (mismo cuerpo que POST):
 * un milestone de cada punta, o null para volver al project entero; lo que no
 * viene no se toca. Un milestone que no es de su project es 400 `milestone`.
 */
export async function PATCH(req: NextRequest, props: Props) {
  const { id } = await props.params;
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  const parsed = planDependencySchema.safeParse(await readJson(req));
  if (!parsed.success) return invalidBody(parsed.error);
  const { otherId, type, blockerMilestoneId, blockedMilestoneId } = parsed.data;
  const res = await setPlanDependencyAnchors(ctx.scope, id, otherId, type, { blockerMilestoneId, blockedMilestoneId });
  if (!res.ok) return depError(res.error);
  const plan = await getAccessiblePlan(id, ctx.scope);
  if (!plan) return notFound();
  return NextResponse.json(await listPlanDependencies(plan, ctx.scope));
}

/** Quita una dependencia (mismo cuerpo que POST). */
export async function DELETE(req: NextRequest, props: Props) {
  const { id } = await props.params;
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  const parsed = planDependencySchema.safeParse(await readJson(req));
  if (!parsed.success) return invalidBody(parsed.error);
  if (!(await removePlanDependency(ctx.scope, ctx.actorId, id, parsed.data.otherId, parsed.data.type))) return notFound();
  const plan = await getAccessiblePlan(id, ctx.scope);
  if (!plan) return notFound();
  return NextResponse.json(await listPlanDependencies(plan, ctx.scope));
}
