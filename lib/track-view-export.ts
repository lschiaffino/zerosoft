/**
 * Track — exportar la vista abierta a CSV (⌘K › Export view as CSV, como Linear).
 * Mismas columnas que el export del workspace (y que lee el import de CSV), con
 * los issues en el orden en que se ven: grupos en su orden propio (el que se
 * arrastró en la vista), sub-grupos adentro y el orden de la vista en cada uno.
 * Sin base de datos: corre en el navegador con lo que devuelve /api/track/issues.
 */
import { EXPORT_COLUMNS, toCsv } from './track-import-map';
import type { TrackIssueWithStatus } from './track-data';
import { groupIssues, orderGroups, type GroupContext, type IssueGroupBy } from './track-views';

/** Tope de issues por export (el de Linear para admins): más que eso, que filtren. */
export const VIEW_EXPORT_MAX = 2000;

/** Descripción guardada como bloques JSON (o texto plano heredado) a texto. */
export function descriptionText(raw: string | null | undefined): string {
  if (!raw) return '';
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.map((b: { text?: string }) => b.text ?? '').join('\n');
  } catch {
    // Texto plano heredado.
  }
  return raw;
}

/** Una fila de la lista (lo que devuelve /api/track/issues). */
export type ViewExportIssue = TrackIssueWithStatus;

/** Nombres de los labels del issue (JSON con id, name y color), separados por coma. */
function labelNames(raw: string | null | undefined): string {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed.map((l: { name?: unknown }) => (typeof l?.name === 'string' ? l.name : '')).filter(Boolean).join(', ') : '';
  } catch {
    return '';
  }
}

export interface ViewExportGrouping {
  groupBy: IssueGroupBy;
  subGroupBy?: IssueGroupBy;
  ctx?: GroupContext;
  /** Orden propio de los grupos de la vista (claves), si se reordenaron. */
  groupOrder?: readonly string[];
}

/** Los issues en el orden de la vista: cada grupo (y sub-grupo) en su lugar, sin repetir ninguno. */
export function viewExportOrder<T extends ViewExportIssue>(issues: T[], g: ViewExportGrouping): T[] {
  const ctx = g.ctx ?? {};
  const groups = orderGroups(groupIssues(issues, g.groupBy, ctx), g.groupOrder ? [...g.groupOrder] : undefined);
  const sub = g.subGroupBy && g.subGroupBy !== 'none' && g.subGroupBy !== g.groupBy ? g.subGroupBy : null;
  const seen = new Set<string>();
  const out: T[] = [];
  for (const group of groups) {
    const parts = sub ? groupIssues(group.issues, sub, { ...ctx, includeEmpty: false }).map((s) => s.issues) : [group.issues];
    for (const part of parts) {
      for (const issue of part) {
        if (seen.has(issue.id)) continue;
        seen.add(issue.id);
        out.push(issue);
      }
    }
  }
  // Lo que ningún grupo tomó (no debería pasar) va al final, para no perder filas.
  for (const issue of issues) if (!seen.has(issue.id)) out.push(issue);
  return out;
}

/** CSV de la vista; `teamName` da el nombre del team de cada issue (columna Project, como el export del workspace). */
export function viewCsv(issues: ViewExportIssue[], teamName: (projectId: string) => string): string {
  return toCsv(
    EXPORT_COLUMNS,
    issues.map((i) => [
      i.identifier,
      i.title,
      descriptionText(i.description),
      i.status_name ?? '',
      i.priority,
      i.assignee_email ?? '',
      labelNames(i.labels),
      i.estimate ?? '',
      i.cycle_name ?? '',
      i.milestone_name ?? '',
      i.parent_identifier ?? '',
      i.due_date ?? '',
      i.created_at,
      i.updated_at,
      teamName(i.project_id),
    ]),
  );
}

/** Nombre del archivo: track-<vista>-<día>.csv, con la vista en minúsculas y sin caracteres raros. */
export function viewCsvFilename(name: string, day: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/, '');
  return `track-${slug || 'issues'}-${day}.csv`;
}

/**
 * Todas las páginas de la consulta de la vista (hasta VIEW_EXPORT_MAX). `fetchPage` es el mismo
 * pedido que usa la lista, así el export ve exactamente lo que deja ver el servidor.
 */
export async function fetchViewIssues<T extends { id: string }>(
  fetchPage: (page: number) => Promise<{ rows: T[]; total: number }>,
  pageSize: number,
  max = VIEW_EXPORT_MAX,
): Promise<{ rows: T[]; total: number }> {
  const rows: T[] = [];
  const seen = new Set<string>();
  let total = 0;
  for (let page = 1; rows.length < max; page++) {
    const res = await fetchPage(page);
    total = res.total;
    for (const r of res.rows) {
      if (seen.has(r.id)) continue;
      seen.add(r.id);
      rows.push(r);
    }
    if (res.rows.length < pageSize || rows.length >= total) break;
  }
  return { rows: rows.slice(0, max), total };
}
