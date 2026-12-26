import { after, NextRequest, NextResponse } from 'next/server';
import { emitPageCreated } from '@/lib/docs-events';
import { getCurrentUser } from '@/lib/session';
import { createDocPage, getDocPageRow, listDocPageSummaries } from '@/lib/docs';
import { docPageCreateSchema } from '@/lib/docs-schema';
import { forbidden, unauthorized, invalidBody } from '@/lib/docs-http';
import { canCreateDocPage, docsHidden } from '@/lib/docs-guard';
import { sidebarChildren } from '@/lib/docs-sidebar';
import { logDocsAudit, requestIp } from '@/lib/docs-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Tamaño de página por defecto y máximo de GET /api/docs/pages. */
const DOCS_PAGES_LIMIT = 200;
const DOCS_PAGES_MAX = 500;

/**
 * Lista liviana (sin el contenido de cada página) y paginada:
 * ?limit=<1..500>&offset=<n>. `nextOffset` es null en la última página.
 * El contenido se pide por página en /api/docs/pages/:id.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const sp = req.nextUrl.searchParams;
  // ?parent=<id>: las hijas de una página, para desplegarla en el sidebar (con cuántas hijas tiene cada una).
  const parent = sp.get('parent');
  if (parent) {
    const all = await listDocPageSummaries(user.id, { archived: false, hide: await docsHidden(user) });
    return NextResponse.json({ rows: sidebarChildren(all, parent), nextOffset: null });
  }
  const limit = Math.min(Math.max(Number(sp.get('limit')) || DOCS_PAGES_LIMIT, 1), DOCS_PAGES_MAX);
  const offset = Math.max(Math.floor(Number(sp.get('offset')) || 0), 0);
  // Uno de más para saber si hay otra página sin un COUNT aparte.
  const rows = await listDocPageSummaries(user.id, { archived: false, limit: limit + 1, offset, hide: await docsHidden(user) });
  const more = rows.length > limit;
  return NextResponse.json({ rows: more ? rows.slice(0, limit) : rows, nextOffset: more ? offset + limit : null });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const body: unknown = await req.json().catch(() => null);
  const parsed = docPageCreateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);

  // Miembros con rol de lectura o comentario no crean páginas en el workspace.
  if (!(await canCreateDocPage(user, parsed.data))) return forbidden();
  const page = await createDocPage(user.id, parsed.data, { actorId: user.actingUser?.id ?? user.id });
  // Flow y webhooks: solo a quien puede abrir la página (teamspaces privados).
  after(async () => {
    const row = await getDocPageRow(page.id);
    if (row) await emitPageCreated(user.id, row, user.actingUser?.id ?? user.id).catch(() => {});
  });
  await logDocsAudit({
    workspaceId: user.id,
    actor: user.actingUser ?? user,
    action: 'page.created',
    page: { id: page.id, title: page.title },
    ip: requestIp(req.headers),
  });
  return NextResponse.json(page, { status: 201 });
}
