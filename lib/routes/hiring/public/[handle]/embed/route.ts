import type { NextRequest } from 'next/server';
import { publishedCareers, publishedJobs } from '@/lib/hiring/careers';
import { EMBED_NOT_FOUND, embedData, embedScript } from '@/lib/hiring/embed';
import { hiringLimit } from '@/lib/hiring/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ handle: string }> };

const JS = 'application/javascript; charset=utf-8';

/** GET: el script de la lista de puestos para el sitio de la empresa (público, como la página de empleos). */
export async function GET(req: NextRequest, { params }: Ctx) {
  // Lo pide cada visita del sitio que lo embebe: más margen que el feed.
  const limited = await hiringLimit(req, 'embed', 300, 3600);
  if (limited) return limited;
  const careers = await publishedCareers((await params).handle.toLowerCase());
  if (!careers) return new Response(EMBED_NOT_FOUND, { status: 404, headers: { 'content-type': JS, 'cache-control': 'public, max-age=60' } });
  const jobs = await publishedJobs(careers.settings.workspace_id);
  return new Response(embedScript(embedData(careers, jobs)), {
    headers: {
      'content-type': JS,
      'cache-control': 'public, max-age=300',
      // Se carga desde otros sitios con <script>.
      'cross-origin-resource-policy': 'cross-origin',
    },
  });
}
