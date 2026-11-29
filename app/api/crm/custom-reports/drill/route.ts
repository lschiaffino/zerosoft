import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/session';
import { requestLocale } from '@/lib/request-locale';
import { drillCustomReport } from '@/lib/crm-dashboards';
import { drillSegmentSchema } from '@/lib/crm-dashboard-library';
import { reportConfigSchema } from '@/lib/crm-report-builder';
import { dashboardErrorResponse, sessionTileViewer } from '@/lib/crm-dashboards-session';
import { invalidBody, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const bodySchema = z.object({ config: reportConfigSchema, segment: drillSegmentSchema });

/** Registros detrás de una barra, porción, fila o número del constructor de reportes (solo los que la persona ve). */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const body: unknown = await req.json().catch(() => null);
  const parsed = bodySchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);
  const locale = requestLocale(req.cookies.get('NEXT_LOCALE')?.value, req.headers.get('accept-language'));
  try {
    return NextResponse.json(await drillCustomReport(await sessionTileViewer(user, locale), parsed.data.config, parsed.data.segment));
  } catch (e) {
    return dashboardErrorResponse(e);
  }
}
