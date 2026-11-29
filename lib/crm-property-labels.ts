/**
 * CRM: nombres propios de las propiedades de fábrica del workspace (Ajustes ›
 * Datos › Nombres de propiedades). Sin fila, el nombre traducido de siempre.
 * Las páginas del CRM los aplican con crmTranslations (servidor) y el layout
 * del CRM con los mensajes del cliente. Server-only.
 */
import { cache } from 'react';
import { getTranslations } from 'next-intl/server';
import { getDb, type Db } from './db';
import {
  cleanPropertyLabel,
  isLabelEntity,
  isLabelProperty,
  labelOverrides,
  withLabelOverrides,
  type LabelEntity,
  type PropertyLabel,
} from './crm-property-labels-shared';

export * from './crm-property-labels-shared';

export class PropertyLabelError extends Error {
  constructor(public code: 'invalid_input' | 'not_found') {
    super(code);
    this.name = 'PropertyLabelError';
  }
}

/** Los nombres propios del workspace. */
export async function listPropertyLabels(ws: string, db: Db = getDb()): Promise<PropertyLabel[]> {
  const rows = (await db
    .prepare('SELECT entity, property, label FROM crm_property_labels WHERE user_id = ? ORDER BY entity, property')
    .all(ws)) as Array<{ entity: string; property: string; label: string }>;
  return rows.filter((r) => isLabelEntity(r.entity) && isLabelProperty(r.entity, r.property) && r.label) as PropertyLabel[];
}

/** Una lectura por pedido aunque la pidan el layout y la página. */
const cachedOverrides = cache(async (ws: string) => labelOverrides(await listPropertyLabels(ws)));

/** Clave de traducción → nombre propio del workspace. */
export async function propertyLabelOverrides(ws: string, db?: Db): Promise<Record<string, string>> {
  return db ? labelOverrides(await listPropertyLabels(ws, db)) : cachedOverrides(ws);
}

/** Cambia el nombre de una propiedad; vacío vuelve al de siempre. */
export async function setPropertyLabel(ws: string, entity: LabelEntity, property: string, label: string, db: Db = getDb()): Promise<PropertyLabel[]> {
  if (!isLabelEntity(entity) || !isLabelProperty(entity, property)) throw new PropertyLabelError('not_found');
  const name = cleanPropertyLabel(label);
  if (!name) {
    await db.prepare('DELETE FROM crm_property_labels WHERE user_id = ? AND entity = ? AND property = ?').run(ws, entity, property);
  } else {
    await db
      .prepare(
        `INSERT INTO crm_property_labels (user_id, entity, property, label, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
         ON CONFLICT(user_id, entity, property) DO UPDATE SET label = excluded.label, updated_at = excluded.updated_at`,
      )
      .run(ws, entity, property, name);
  }
  return listPropertyLabels(ws, db);
}

/** El `t` del namespace crm con los nombres propios del workspace encima (páginas del servidor del CRM). */
export async function crmTranslations(locale: string, ws: string) {
  const [t, overrides] = await Promise.all([
    getTranslations({ locale, namespace: 'crm' }),
    propertyLabelOverrides(ws).catch(() => ({}) as Record<string, string>),
  ]);
  return withLabelOverrides(t, overrides);
}
