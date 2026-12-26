import { after, NextRequest, NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/session';
import { crmError, unauthorized } from '@/lib/crm-http';
import { requestLocale } from '@/lib/request-locale';
import { getUserTimeZone } from '@/lib/user-tz';
import { createExportJob, ExportJobError, getExportJob, listExportJobs, runExportJob } from '@/lib/crm-export-jobs';
import { GET as viewHandler } from '../route';
import { GET as ticketsHandler } from '../../tickets/export/route';
import { GET as meetingsHandler } from '../../meetings/export/route';
import { GET as callsHandler } from '../../calls/export/route';
import { logCrmAudit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// El export arranca acá mismo (after): una vista grande puede tardar.
export const maxDuration = 300;

/**
 * Exports por mail de las vistas grandes (lib/crm-export-jobs.ts).
 * GET: los pedidos de quien llama (`?id=` para uno). POST: pide el export
 * completo de una vista ({ entity, format, list, columns }); arranca en
 * segundo plano y llega un mail con el link cuando está listo.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const id = req.nextUrl.searchParams.get('id');
  if (id !== null) {
    const job = await getExportJob(user, id);
    return job ? NextResponse.json({ job }) : crmError(404, 'not_found');
  }
  return NextResponse.json({ jobs: await listExportJobs(user) });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') return crmError(400, 'invalid_input');
  try {
    const job = await createExportJob(
      user,
      { entity: body.entity, format: body.format, list: body.list, columns: body.columns },
      { locale: requestLocale(req.cookies.get('NEXT_LOCALE')?.value, req.headers.get('accept-language')), timeZone: await getUserTimeZone() },
    );
    await logCrmAudit(user, 'export.emailed', {
      entity: job.entity.startsWith('obj:') ? 'object' : job.entity,
      meta: { format: job.format, kind: 'view' },
      headers: req.headers,
    });
    // Sin esperar al cron: si esta corrida se corta, el cron de cada minuto lo retoma.
    after(() => runExportJob(job.id, { view: viewHandler, tickets: ticketsHandler, meetings: meetingsHandler, calls: callsHandler }).catch(() => null));
    return NextResponse.json({ job }, { status: 201 });
  } catch (err) {
    if (err instanceof ExportJobError) return crmError(err.status, err.code);
    throw err;
  }
}
