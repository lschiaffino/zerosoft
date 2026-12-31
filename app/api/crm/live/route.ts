import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/session';
import { sessionScope } from '@/lib/crm-visibility';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import { LIVE_ENTITIES, LIVE_KINDS, MAX_LIVE_IDS, crmListSignature, objectListSignature, dataSettingsSignature, listSignature, recordSignature, settingsSignature, tasksSignature } from '@/lib/crm-live';
import { sessionQueueViewer } from '@/lib/crm-task-queues';
import { sessionChatReader } from '@/lib/crm-chat-privacy';
import { invalidBody, notFound, unauthorized } from '@/lib/crm-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const id = z.string().min(1).max(80);
const liveSchema = z.union([
  z.object({
    /** Tabla o board: las filas que la persona tiene en pantalla. */
    list: z.enum(LIVE_ENTITIES),
    ids: z.array(id).max(MAX_LIVE_IDS).optional(),
    pipelineId: id.optional(),
  }),
  z.object({
    /** Ficha o vista previa de un registro (también la de un lead, un ticket o un registro de un objeto propio). */
    record: z.object({ kind: z.enum(LIVE_KINDS), id }),
  }),
  z.object({
    /** Listado de un objeto propio: las filas que la persona tiene en pantalla. */
    object: id,
    ids: z.array(id).max(MAX_LIVE_IDS).optional(),
  }),
  z.object({
    /** Página de una lista: sus miembros y sus filas (lib/crm-live.ts crmListSignature). */
    crmList: id,
  }),
  z.object({
    /** Índice de Tareas: las filas que la persona tiene en pantalla. */
    tasks: z.literal(true),
    ids: z.array(id).max(MAX_LIVE_IDS).optional(),
  }),
  z.object({
    /** Solo los ajustes (una página del CRM sin tabla ni ficha en vivo: reportes, dashboards, ajustes). */
    settings: z.literal(true),
  }),
  z.object({
    /** Ajustes › Datos abierto: además de los nombres, lo de cada panel (lib/crm-live.ts dataSettingsSignature). */
    data: z.literal(true),
  }),
]);

/**
 * CRM en vivo (sin websockets, como Track): devuelve una firma que cambia
 * cuando un compañero cambia algo que esta persona ve, y la vista recarga por
 * sus rutas de siempre (que aplican el alcance). Nunca devuelve datos: la firma
 * se arma solo con los registros y campos que ve (lib/crm-live.ts). `labels`
 * es la firma de los nombres de propiedades y opciones del workspace: cuando
 * cambia, la vista recarga el layout del CRM con los nombres nuevos.
 */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = liveSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const viewer = sessionFieldViewer(user);
  const body = parsed.data;
  if ('settings' in body) {
    const labels = await settingsSignature(viewer);
    return NextResponse.json({ sig: labels, labels });
  }
  if ('data' in body) {
    const [sig, labels] = await Promise.all([dataSettingsSignature(viewer), settingsSignature(viewer).catch(() => undefined)]);
    return NextResponse.json({ sig, labels });
  }
  const scope = await sessionScope(user);
  // Sin la firma de nombres (falló su lectura), la de los datos sigue llegando.
  const labelsSig = settingsSignature(viewer).catch(() => undefined);
  if ('crmList' in body) {
    const [sig, labels] = await Promise.all([crmListSignature(viewer, scope, body.crmList), labelsSig]);
    if (sig === null) return notFound();
    return NextResponse.json({ sig, labels });
  }
  if ('tasks' in body) {
    const chatReader = await sessionChatReader(user, null);
    const [sig, labels] = await Promise.all([tasksSignature(sessionQueueViewer(user), scope, chatReader, body.ids), labelsSig]);
    return NextResponse.json({ sig, labels });
  }
  if ('object' in body) {
    const [sig, labels] = await Promise.all([objectListSignature(viewer, scope, body.object, body.ids), labelsSig]);
    if (sig === null) return notFound();
    return NextResponse.json({ sig, labels });
  }
  if ('record' in body) {
    const [sig, labels] = await Promise.all([recordSignature(viewer, scope, body.record.kind, body.record.id), labelsSig]);
    if (sig === null) return notFound();
    return NextResponse.json({ sig, labels });
  }
  const [sig, labels] = await Promise.all([listSignature(viewer, scope, body.list, { ids: body.ids, pipelineId: body.pipelineId }), labelsSig]);
  return NextResponse.json({ sig, labels });
}
