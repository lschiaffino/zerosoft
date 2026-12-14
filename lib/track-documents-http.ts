/**
 * Rutas de los documentos de projects e iniciativas (lib/track-documents):
 * documents y documents/[pageId] en lib/routes/track/{plans,initiatives}/[id],
 * y los de un team en lib/routes/track/projects/[id].
 *
 * Acceso: quien ve el project o la iniciativa hoy (workspace de la sesión, y
 * no invitada de Track). Otro workspace, anónimo o invitado: 404/401. Las
 * páginas, además, según sus permisos de Docs.
 */
import { NextRequest, NextResponse } from 'next/server';
import { planningContext, readJson } from './track-planning-http';
import { getAccessiblePlan } from './track-plans';
import { getAccessibleInitiative } from './track-initiatives';
import { canAccessTrackProject, getProject } from './track-data';
import { addEntityDocument, createEntityDocument, listEntityDocuments, removeEntityDocument, type DocumentEntityType } from './track-documents';
import { entityDocumentSchema } from './track-planning-schema';
import { invalidBody, notFound, trackError, unauthorized } from './track-http';
import { emitPageCreated } from './docs-events';
import { logDocsAudit, requestIp } from './docs-audit';

type Params = { params: Promise<{ id: string; pageId?: string }> };

async function load(type: DocumentEntityType, id: string) {
  const ctx = await planningContext();
  if (!ctx) return { ok: false, error: unauthorized() } as const;
  // Un team: quien lo ve (canAccessTrackProject: teams privados e invitadas a ese team).
  if (type === 'team') {
    const team = await getProject(id);
    if (!team || !(await canAccessTrackProject(team, ctx.scope.teamId, ctx.scope.ownerId))) return { ok: false, error: notFound() } as const;
    return { ok: true, ctx, entityId: team.id } as const;
  }
  const row = type === 'plan' ? await getAccessiblePlan(id, ctx.scope) : await getAccessibleInitiative(id, ctx.scope);
  if (!row) return { ok: false, error: notFound() } as const;
  return { ok: true, ctx, entityId: row.id } as const;
}

export function entityDocumentRoutes(type: DocumentEntityType) {
  return {
    /** GET documents: las páginas de Docs enlazadas que quien pide puede abrir. */
    async list(_req: NextRequest, props: Params): Promise<NextResponse> {
      const { id } = await props.params;
      const r = await load(type, id);
      if (!r.ok) return r.error;
      return NextResponse.json({ rows: await listEntityDocuments(type, r.entityId, r.ctx.user) });
    },
    /** POST documents: { pageId } suma una página que ya existe; { title } crea una nueva. */
    async create(req: NextRequest, props: Params): Promise<NextResponse> {
      const { id } = await props.params;
      const r = await load(type, id);
      if (!r.ok) return r.error;
      const parsed = entityDocumentSchema.safeParse((await readJson(req)) ?? {});
      if (!parsed.success) return invalidBody(parsed.error);
      const { user, actorId } = r.ctx;
      if (parsed.data.pageId) {
        const res = await addEntityDocument(type, r.entityId, parsed.data.pageId, user, actorId);
        if (!res.ok) return notFound();
        return NextResponse.json(res.document, { status: 201 });
      }
      const res = await createEntityDocument(type, r.entityId, parsed.data.title ?? '', user, actorId);
      if (!res.ok) return res.error === 'forbidden' ? trackError(403, 'forbidden') : notFound();
      const page = res.page;
      // Lo mismo que al crear desde Docs: audit log, Flow y webhooks.
      await logDocsAudit({
        workspaceId: user.id,
        actor: user.actingUser ?? user,
        action: 'page.created',
        page: { id: res.document.id, title: res.document.title },
        ip: requestIp(req.headers),
      });
      // emitPageCreated ya difiere el envío (emitEventSoon).
      if (page) await emitPageCreated(user.id, page, actorId).catch(() => {});
      return NextResponse.json(res.document, { status: 201 });
    },
    /** DELETE documents/[pageId]: lo saca de la lista; la página sigue en Docs. */
    async remove(_req: NextRequest, props: Params): Promise<NextResponse> {
      const { id, pageId } = await props.params;
      const r = await load(type, id);
      if (!r.ok) return r.error;
      if (!pageId || !(await removeEntityDocument(type, r.entityId, pageId))) return notFound();
      return NextResponse.json({ ok: true });
    },
  };
}
