import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { deleteTicketPipeline, updateTicketPipeline } from '@/lib/crm-tickets';
import { ticketPipelineUpdateSchema } from '@/lib/crm-schema';
import { crmError, forbidden, invalidBody, notFound, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Renombra o reordena un pipeline de tickets (solo admins). */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const parsed = ticketPipelineUpdateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const pipeline = await updateTicketPipeline(user.id, id, parsed.data);
  return pipeline ? NextResponse.json(pipeline) : notFound();
}

/** Borra un pipeline sin tickets y sus etapas (solo admins); el último no se borra. */
export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const res = await deleteTicketPipeline(user.id, id);
  if (res.ok) return new NextResponse(null, { status: 204 });
  if (res.reason === 'not_found') return notFound();
  return crmError(409, res.reason === 'not_empty' ? 'ticket_pipeline_not_empty' : 'last_ticket_pipeline');
}
