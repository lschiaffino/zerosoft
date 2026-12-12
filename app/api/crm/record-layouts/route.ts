import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { crmError, forbidden, invalidBody, unauthorized } from '@/lib/crm-http';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import { recordLayoutConfigFor, resolveRecordLayout, setRecordLayoutConfig } from '@/lib/crm-record-layout';
import { isRecordLayoutEntity, MAX_ABOUT_PROPERTIES, MAX_TEAM_VIEWS, MAX_VIEW_NAME, MIDDLE_TABS, RECORD_LAYOUT_ENTITIES } from '@/lib/crm-record-layout-shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const key = z.string().min(1).max(120);
const layout = z.object({
  left: z.array(key).max(40),
  right: z.array(key).max(40),
  // Columna del medio: tarjetas del Resumen en orden y orden de las pestañas (la primera abre la ficha).
  // Opcionales: sin ellas, las de siempre.
  overview: z.array(key).max(40).optional(),
  tabs: z.array(z.enum(MIDDLE_TABS)).max(MIDDLE_TABS.length).optional(),
  hidden: z.array(key).max(60),
  about: z.array(key).max(MAX_ABOUT_PROPERTIES + 10),
});
const putSchema = z.object({
  entity: z.enum(RECORD_LAYOUT_ENTITIES),
  default: layout,
  views: z
    .array(
      z.object({
        id: z.string().max(64).optional(),
        name: z.string().max(MAX_VIEW_NAME * 2),
        teamIds: z.array(z.string().min(1).max(64)).max(100),
        layout,
      }),
    )
    .max(MAX_TEAM_VIEWS),
});

/**
 * GET ?entity=contacts|companies|deals → la ficha que le toca a quien pregunta
 * (`layout`, con `viewId` de la vista de su equipo o null) y la configuración
 * entera del objeto (`config`: vista por defecto y vistas por equipo, en orden).
 * Las propiedades personalizadas que la persona tiene ocultas no salen.
 * `canEdit`: owner/admin.
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const entity = req.nextUrl.searchParams.get('entity');
  if (!isRecordLayoutEntity(entity)) return crmError(400, 'invalid_input');
  const viewer = sessionFieldViewer(user);
  const [resolved, config] = await Promise.all([resolveRecordLayout(viewer, entity), recordLayoutConfigFor(viewer, entity)]);
  const { viewId, ...mine } = resolved;
  return NextResponse.json({ entity, layout: mine, viewId, config, canEdit: isWorkspaceAdmin(user) });
}

/**
 * Reemplaza la configuración de la ficha de un objeto (owner/admin): la vista
 * por defecto y las vistas por equipo, en orden de prioridad. Tarjetas,
 * propiedades o equipos que no existen se descartan.
 */
export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  if (!isWorkspaceAdmin(user)) return forbidden();
  const parsed = putSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const { entity, ...input } = parsed.data;
  const config = await setRecordLayoutConfig(user.id, entity, input);
  return NextResponse.json({ entity, config });
}
