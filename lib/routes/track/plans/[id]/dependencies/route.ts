import { NextRequest, NextResponse } from 'next/server';
import { planningContext, readJson } from '@/lib/track-planning-http';
import { getAccessiblePlan } from '@/lib/track-plans';
import { addPlanDependency, listPlanDependencies, removePlanDependency } from '@/lib/track-plan-dependencies';
import { planDependencySchema } from '@/lib/track-planning-schema';
import { invalidBody, notFound, trackError, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

/** Dependencias del project (como Linear): los projects que lo bloquean y los que bloquea, con el conflicto de fechas de cada una. */
export async function GET(_req: NextRequest, props: Props) {
  const { id } = await props.params;
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  const plan = await getAccessiblePlan(id, ctx.scope);
  if (!plan) return notFound();
  return NextResponse.json(await listPlanDependencies(plan, ctx.scope));
}

/** Suma una dependencia: `type` blocked_by (el otro bloquea a este) o blocking (este bloquea al otro). Sin ciclos. */
export async function POST(req: NextRequest, props: Props) {
  const { id } = await props.params;
  const ctx = await planningContext();
  if (!ctx) return unauthorized();
  const parsed = planDependencySchema.safeParse(await readJson(req));
  if (!parsed.success) return invalidBody(parsed.error);
  const res = await addPlanDependency(ctx.scope, ctx.actorId, id, parsed.data.otherId, parsed.data.type);
  if (!res.ok) return res.error === 'not_found' ? notFound() : trackError(res.error === 'exists' ? 409 : 400, res.error);
  const plan = await getAccessiblePlan(id, ctx.scope);
  if (!plan) return notFound();
  return NextResponse.json(await listPlanDependencies(plan, ctx.scope), { status: 201 });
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
