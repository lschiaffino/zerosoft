import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { crmError, forbidden, invalidBody, unauthorized } from '@/lib/crm-http';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import { recordLayoutConfigFor, resolveRecordLayout, setRecordLayoutConfig } from '@/lib/crm-record-layout';
import { getObject } from '@/lib/crm-objects';
import {
  CUSTOM_CARD_TYPES,
  MAX_CARD_NAME,
  MAX_CARD_PROPERTIES,
  MAX_CARD_URL,
  MAX_CUSTOM_CARDS,
  isObjectRecordEntity,
  isRecordLayoutEntity,
  MAX_ABOUT_PROPERTIES,
  MAX_CUSTOM_TABS,
  MAX_TAB_CARDS,
  MAX_TAB_NAME,
  MAX_TEAM_VIEWS,
  MAX_VIEW_NAME,
  MIDDLE_TABS,
  RECORD_LAYOUT_ENTITIES,
  type RecordLayoutEntity,
} from '@/lib/crm-record-layout-shared';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const key = z.string().min(1).max(120);
const layout = z.object({
  left: z.array(key).max(40),
  right: z.array(key).max(40),
  // Columna del medio: tarjetas del Resumen en orden y orden de las pestañas (la primera abre la ficha).
  // Opcionales: sin ellas, las de siempre.
  overview: z.array(key).max(40).optional(),
  tabs: z.array(z.string().min(1).max(40)).max(MIDDLE_TABS.length + MAX_CUSTOM_TABS).optional(),
  // Pestañas propias (nombre y tarjetas); lib/crm-record-layout-shared.ts las limpia.
  customTabs: z
    .array(z.object({ id: z.string().min(1).max(40), name: z.string().max(MAX_TAB_NAME * 2), cards: z.array(key).max(MAX_TAB_CARDS * 2) }))
    .max(MAX_CUSTOM_TABS)
    .optional(),
  hidden: z.array(key).max(60),
  about: z.array(key).max(MAX_ABOUT_PROPERTIES + 10),
  // Tarjetas armadas (de propiedades, de un reporte propio o de una app); lib/crm-record-layout-shared.ts las limpia.
  customCards: z
    .array(
      z.object({
        id: z.string().min(1).max(40),
        name: z.string().max(MAX_CARD_NAME * 2),
        type: z.enum(CUSTOM_CARD_TYPES),
        properties: z.array(key).max(MAX_CARD_PROPERTIES * 2).optional(),
        reportId: z.string().max(64).nullable().optional(),
        // Tarjeta de app: la URL que sirve su contenido (lib/crm-app-cards.ts).
        url: z.string().max(MAX_CARD_URL * 2).nullable().optional(),
      }),
    )
    .max(MAX_CUSTOM_CARDS)
    .optional(),
});
const putSchema = z.object({
  // Un objeto de fábrica o un objeto propio del workspace (`obj:<id>`).
  entity: z.union([z.enum(RECORD_LAYOUT_ENTITIES), z.string().regex(/^obj:[A-Za-z0-9-]{1,64}$/)]),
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

/** Un objeto propio cuenta solo si es de este workspace. */
async function entityExists(workspaceId: string, entity: RecordLayoutEntity): Promise<boolean> {
  if (!isObjectRecordEntity(entity)) return true;
  return !!(await getObject(workspaceId, entity.slice(4)));
}

/**
 * GET ?entity=contacts|companies|deals|leads|obj:<id> → la ficha que le toca a quien pregunta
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
  if (!(await entityExists(user.id, entity))) return crmError(404, 'not_found');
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
  const { entity: rawEntity, ...input } = parsed.data;
  const entity = rawEntity as RecordLayoutEntity;
  if (!(await entityExists(user.id, entity))) return crmError(404, 'not_found');
  const config = await setRecordLayoutConfig(user.id, entity, input);
  return NextResponse.json({ entity, config });
}
