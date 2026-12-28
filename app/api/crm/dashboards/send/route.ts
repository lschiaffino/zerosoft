import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { dashboardSendNowSchema } from '@/lib/crm-dashboards-schema';
import { sessionViewer } from '@/lib/crm-dashboards-session';
import { ScheduleError, sendDashboardNow } from '@/lib/crm-dashboard-schedules';
import { crmError, forbidden, invalidBody, limitAction, notFound, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * "Mandar ahora" (Enviar por email › Una vez, ahora): el dashboard sale en el
 * momento, una sola vez, a personas del workspace que lo ven, cada una con sus
 * números. Con tope por persona para que no sirva de spam.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const body: unknown = await req.json().catch(() => null);
  const parsed = dashboardSendNowSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);
  const limited = await limitAction(realUserId(user), 'crm-dashboard-send', 20, 3600);
  if (limited) return limited;
  try {
    return NextResponse.json(await sendDashboardNow(sessionViewer(user), parsed.data));
  } catch (e) {
    if (e instanceof ScheduleError) {
      if (e.code === 'not_found') return notFound();
      if (e.code === 'forbidden') return forbidden();
      return crmError(400, e.code);
    }
    throw e;
  }
}
