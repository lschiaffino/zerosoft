import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { dashboardScheduleCreateSchema, dashboardScheduleUpdateSchema } from '@/lib/crm-dashboards-schema';
import { sessionViewer } from '@/lib/crm-dashboards-session';
import { createSchedule, deleteSchedule, eligibleRecipients, listSchedules, ScheduleError, updateSchedule } from '@/lib/crm-dashboard-schedules';
import { crmError, forbidden, invalidBody, notFound, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function scheduleError(e: unknown): NextResponse {
  if (e instanceof ScheduleError) {
    if (e.code === 'not_found') return notFound();
    if (e.code === 'forbidden') return forbidden();
    return crmError(400, e.code);
  }
  throw e;
}

/** Envíos por email de un dashboard que la persona ve, y a quién se le puede mandar hoy. */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const dashboardId = req.nextUrl.searchParams.get('dashboardId') ?? '';
  if (!dashboardId) return crmError(400, 'invalid_input');
  try {
    const viewer = sessionViewer(user);
    const rows = await listSchedules(viewer, dashboardId);
    const eligible = await eligibleRecipients(viewer, dashboardId);
    return NextResponse.json({ rows, eligible, self: viewer.personId });
  } catch (e) {
    return scheduleError(e);
  }
}

/** Programa el envío de un dashboard por email (diario, semanal o mensual). */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const body: unknown = await req.json().catch(() => null);
  const parsed = dashboardScheduleCreateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);
  try {
    return NextResponse.json(await createSchedule(sessionViewer(user), parsed.data), { status: 201 });
  } catch (e) {
    return scheduleError(e);
  }
}

/** Cambia un envío (?id=): cuándo sale, a quién y la nota. Quien lo creó o quien administra el dashboard. */
export async function PATCH(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const id = req.nextUrl.searchParams.get('id') ?? '';
  if (!id) return crmError(400, 'invalid_input');
  const body: unknown = await req.json().catch(() => null);
  const parsed = dashboardScheduleUpdateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);
  try {
    return NextResponse.json(await updateSchedule(sessionViewer(user), id, parsed.data));
  } catch (e) {
    return scheduleError(e);
  }
}

/** Frena un envío (?id=): quien lo creó o quien administra el dashboard. */
export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const id = req.nextUrl.searchParams.get('id') ?? '';
  if (!id) return crmError(400, 'invalid_input');
  try {
    await deleteSchedule(sessionViewer(user), id);
    return new NextResponse(null, { status: 204 });
  } catch (e) {
    return scheduleError(e);
  }
}
