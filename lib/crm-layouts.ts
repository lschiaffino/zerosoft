/**
 * CRM — vista previa y tarjetas del board configurables. Server-only. Lo
 * puro (catálogo, limpieza, defaults) está en lib/crm-layouts-shared.ts.
 *
 * La configuración es del workspace y la cambian owner y admins (la ruta lo
 * exige). Lo que recibe cada persona pasa por sus permisos por campo: una
 * propiedad personalizada que tiene oculta no aparece en su configuración,
 * aunque un admin la haya puesto en la vista previa o en las tarjetas.
 */
import { getDb, type Db } from './db';
import { hiddenFieldsFor, type FieldViewer } from './crm-field-perms';
import { recordViewIdFor } from './crm-record-layout';
import {
  defaultCardLayout,
  defaultPreviewLayout,
  sanitizeCardLayout,
  sanitizePreviewLayout,
  withoutHidden,
  type CardLayout,
  type LayoutEntity,
  type PreviewLayout,
} from './crm-layouts-shared';

type Kind = 'preview' | 'card';

function parse(json: string | null | undefined): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(json || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function customNames(workspaceId: string, entity: LayoutEntity, db: Db): Promise<Set<string>> {
  const rows = (await db
    .prepare('SELECT name FROM crm_custom_fields WHERE user_id = ? AND entity = ?')
    .all(workspaceId, entity)) as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

async function readRow(workspaceId: string, kind: Kind, entity: LayoutEntity, scope: string, db: Db): Promise<Record<string, unknown> | null> {
  const row = (await db
    .prepare('SELECT config FROM crm_record_layouts WHERE user_id = ? AND kind = ? AND entity = ? AND scope = ?')
    .get(workspaceId, kind, entity, scope)) as { config: string } | undefined;
  return row ? parse(row.config) : null;
}

async function writeRow(workspaceId: string, kind: Kind, entity: LayoutEntity, scope: string, config: object, db: Db): Promise<void> {
  await db
    .prepare(
      `INSERT INTO crm_record_layouts (user_id, kind, entity, scope, config, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(user_id, kind, entity, scope) DO UPDATE SET config = excluded.config, updated_at = excluded.updated_at`,
    )
    .run(workspaceId, kind, entity, scope, JSON.stringify(config));
}

/** ¿El pipeline es del workspace? */
export async function pipelineInWorkspace(workspaceId: string, pipelineId: string, db: Db = getDb()): Promise<boolean> {
  return !!(await db.prepare('SELECT 1 FROM crm_pipelines WHERE id = ? AND user_id = ?').get(pipelineId, workspaceId));
}

// ---------- Vista previa ----------

/**
 * Configuración guardada (o la de por defecto), sin claves que ya no existen. Sin filtrar por persona.
 * `viewId`: la vista previa de una vista de equipo de la ficha (Ajustes › Datos › Ficha de registro);
 * si esa vista no tiene una propia, la de por defecto.
 */
export async function getPreviewLayout(workspaceId: string, entity: LayoutEntity, db: Db = getDb(), viewId = ''): Promise<PreviewLayout> {
  return (await getPreviewLayoutFor(workspaceId, entity, viewId, db)).layout;
}

/** Como getPreviewLayout, y si la vista de equipo tiene una vista previa propia (`own`). */
export async function getPreviewLayoutFor(
  workspaceId: string,
  entity: LayoutEntity,
  viewId: string,
  db: Db = getDb(),
): Promise<{ layout: PreviewLayout; own: boolean }> {
  const team = viewId ? await readRow(workspaceId, 'preview', entity, viewId, db) : null;
  const raw = team ?? (await readRow(workspaceId, 'preview', entity, '', db));
  const layout = raw ? sanitizePreviewLayout(entity, raw, await customNames(workspaceId, entity, db)) : defaultPreviewLayout(entity);
  return { layout, own: !!team };
}

export async function setPreviewLayout(
  workspaceId: string,
  entity: LayoutEntity,
  input: { properties?: unknown; sections?: unknown },
  db: Db = getDb(),
  viewId = '',
): Promise<PreviewLayout> {
  const clean = sanitizePreviewLayout(entity, input, await customNames(workspaceId, entity, db));
  await writeRow(workspaceId, 'preview', entity, viewId, clean, db);
  return clean;
}

/**
 * La vista previa para esta persona: la de la vista de equipo que le toca en la ficha (si tiene una
 * propia) o la de por defecto, sin las personalizadas que tiene ocultas.
 */
export async function resolvePreviewLayout(viewer: FieldViewer, entity: LayoutEntity, db: Db = getDb()): Promise<PreviewLayout> {
  const viewId = await recordViewIdFor(viewer, entity, db);
  const { layout } = await getPreviewLayoutFor(viewer.workspaceId, entity, viewId ?? '', db);
  return withoutHidden(layout, await hiddenFieldsFor(viewer, entity, db));
}

/** La vista previa de una vista (la de por defecto con `viewId` vacío) como la ve esta persona en Ajustes. */
export async function previewLayoutFor(viewer: FieldViewer, entity: LayoutEntity, viewId = '', db: Db = getDb()): Promise<{ layout: PreviewLayout; own: boolean }> {
  const [got, hidden] = await Promise.all([getPreviewLayoutFor(viewer.workspaceId, entity, viewId, db), hiddenFieldsFor(viewer, entity, db)]);
  return { layout: withoutHidden(got.layout, hidden), own: got.own };
}

// ---------- Tarjetas del board de deals (por pipeline) ----------

export async function getCardLayout(workspaceId: string, pipelineId: string, db: Db = getDb()): Promise<CardLayout> {
  const raw = await readRow(workspaceId, 'card', 'deals', pipelineId, db);
  if (!raw) return defaultCardLayout();
  return sanitizeCardLayout(raw, await customNames(workspaceId, 'deals', db));
}

/** Guarda las tarjetas de un pipeline del workspace. null si el pipeline no es del workspace. */
export async function setCardLayout(
  workspaceId: string,
  pipelineId: string,
  input: { properties?: unknown },
  db: Db = getDb(),
): Promise<CardLayout | null> {
  if (!(await pipelineInWorkspace(workspaceId, pipelineId, db))) return null;
  const clean = sanitizeCardLayout(input, await customNames(workspaceId, 'deals', db));
  await writeRow(workspaceId, 'card', 'deals', pipelineId, clean, db);
  return clean;
}

/** Las tarjetas para esta persona: sin las personalizadas que tiene ocultas. */
export async function resolveCardLayout(viewer: FieldViewer, pipelineId: string, db: Db = getDb()): Promise<CardLayout> {
  const layout = await getCardLayout(viewer.workspaceId, pipelineId, db);
  return withoutHidden(layout, await hiddenFieldsFor(viewer, 'deals', db));
}

// ---------- Tarjetas del board de leads (una sola configuración por workspace) ----------

export async function getLeadCardLayout(workspaceId: string, db: Db = getDb()): Promise<CardLayout> {
  const raw = await readRow(workspaceId, 'card', 'leads', '', db);
  if (!raw) return defaultCardLayout('leads');
  return sanitizeCardLayout(raw, await customNames(workspaceId, 'leads', db), 'leads');
}

export async function setLeadCardLayout(workspaceId: string, input: { properties?: unknown }, db: Db = getDb()): Promise<CardLayout> {
  const clean = sanitizeCardLayout(input, await customNames(workspaceId, 'leads', db), 'leads');
  await writeRow(workspaceId, 'card', 'leads', '', clean, db);
  return clean;
}

/** Las tarjetas de lead para esta persona: sin las personalizadas que tiene ocultas. */
export async function resolveLeadCardLayout(viewer: FieldViewer, db: Db = getDb()): Promise<CardLayout> {
  const layout = await getLeadCardLayout(viewer.workspaceId, db);
  return withoutHidden(layout, await hiddenFieldsFor(viewer, 'leads', db));
}

/** Vuelve a lo de por defecto. */
export async function resetLayout(workspaceId: string, kind: Kind, entity: LayoutEntity, scope: string, db: Db = getDb()): Promise<void> {
  await db
    .prepare('DELETE FROM crm_record_layouts WHERE user_id = ? AND kind = ? AND entity = ? AND scope = ?')
    .run(workspaceId, kind, entity, scope);
}
