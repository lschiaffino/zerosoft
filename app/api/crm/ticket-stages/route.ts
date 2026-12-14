import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { createTicketStage, ensureTicketStages } from '@/lib/crm-tickets';
import { ticketStageCreateSchema } from '@/lib/crm-schema';
import { forbidden, invalidBody, notFound, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Etapas de tickets de todos los pipelines, en orden (se siembran con las de HubSpot la primera vez).
 * `pipeline=<id>`: solo las de ese pipeline.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const pipeline = req.nextUrl.searchParams.get('pipeline');
  const rows = await ensureTicketStages(user.id);
  return NextResponse.json({ rows: pipeline ? rows.filter((s) => s.pipeline_id === pipeline) : rows });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const parsed = ticketStageCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const stage = await createTicketStage(user.id, parsed.data);
  return stage ? NextResponse.json(stage, { status: 201 }) : notFound();
}
