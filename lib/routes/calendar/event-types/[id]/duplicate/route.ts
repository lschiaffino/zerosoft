import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { actorIdOf, logCalActivity } from '@/lib/calendar-activity';
import { duplicateEventType, getEventType, CalendarError } from '@/lib/calendar';
import { invalidBody, notFound, unauthorized, crmError } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const duplicateSchema = z.object({ title: z.string().trim().min(1).max(200).optional() }).strict();

/**
 * POST { title? } duplica el tipo de evento (reglas, preguntas, horario, hosts
 * y pasos de workflow) con un slug nuevo. Los pasos de workflow mandan SMS y
 * webhooks a cuenta del workspace: solo se copian si duplica un admin.
 */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = duplicateSchema.safeParse((await req.json().catch(() => null)) ?? {});
  if (!parsed.success) return invalidBody(parsed.error);
  try {
    const source = await getEventType(user.id, id);
    if (!source) return notFound();
    const copy = await duplicateEventType(user.id, id, {
      title: parsed.data.title ?? `${source.title} (copy)`,
      withWorkflows: isWorkspaceAdmin(user),
    });
    if (!copy) return notFound();
    await logCalActivity(user.id, actorIdOf(user), 'event_type.created', { type: 'event_type', id: copy.id, summary: copy.title });
    return NextResponse.json(copy, { status: 201 });
  } catch (err) {
    if (err instanceof CalendarError) return crmError(err.status, err.code);
    return crmError(500, 'generic');
  }
}
