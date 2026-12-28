import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { createTicketPipeline, ensureTicketPipelines } from '@/lib/crm-tickets';
import { ticketPipelineCreateSchema } from '@/lib/crm-schema';
import { forbidden, invalidBody, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Pipelines de tickets del workspace con sus etapas (la primera vez se siembra el de fábrica). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  return NextResponse.json({ rows: await ensureTicketPipelines(user.id) });
}

/** Pipeline nuevo (solo admins), con las etapas que se pasen o las de fábrica. */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const parsed = ticketPipelineCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  return NextResponse.json(await createTicketPipeline(user.id, parsed.data), { status: 201 });
}
