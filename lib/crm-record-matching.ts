/**
 * CRM: "Elegir los N de esta vista" en las tablas de tickets y de leads, como
 * en HubSpot. El cliente manda la query del listado (con la vista activa `sv`)
 * y el server la vuelve a evaluar con quien pide, igual que "Exportar la vista"
 * (app/api/crm/tickets/export y lib/crm-export-records.ts): su alcance por
 * owner, sus vistas y sus permisos por campo. Siempre con tope
 * (RECORD_MATCHING_CAP). Server-only.
 */
import { sessionScope } from './crm-visibility';
import { sessionFieldViewer, fieldAccessFor } from './crm-field-perms';
import { listViewContext, sessionViewViewer } from './crm-views';
import { resolveViewState, SAVED_VIEW_PARAM } from './crm-views-shared';
import { listFilterFor } from './crm-filter-http';
import { listTicketsForExport, ticketFilterFromState } from './crm-tickets';
import { listLeadsView } from './crm-leads';
import { leadViewFilter } from './crm-export-records';
import { getUserTimeZone } from './user-tz';
import { parseListQuery } from './crm-list-matching';
import type { TeamRole } from './teams';

export type RecordMatchingEntity = 'tickets' | 'leads';

type MatchingUser = { id: string; role: TeamRole; actingUser?: { id: string } | null };

export type RecordMatchingResult = { ids: string[]; total: number } | { error: 'invalid_input' };

/** Ids (hasta `cap`, en el orden de la tabla) y total de los tickets o leads que la tabla muestra con esta query. */
export async function resolveRecordMatching(
  user: MatchingUser,
  entity: RecordMatchingEntity,
  rawQuery: string,
  cap: number,
): Promise<RecordMatchingResult> {
  const params = parseListQuery(rawQuery);
  if (!params) return { error: 'invalid_input' };
  // Solo la tabla tiene casillas: el tablero no elige "todos los de la vista".
  delete params.view;
  const viewer = sessionFieldViewer(user);
  // Quien mira (con "ver como", la persona elegida): `me` en el owner de una vista es esa persona.
  const viewerId = user.actingUser?.id ?? user.id;
  const [access, scope, viewViewer, timeZone] = await Promise.all([
    fieldAccessFor(viewer, entity),
    sessionScope(user),
    sessionViewViewer(user),
    getUserTimeZone(),
  ]);
  const views = await listViewContext(viewViewer, entity, params[SAVED_VIEW_PARAM], access.hidden);
  const { state } = resolveViewState(entity, params, views.activeQuery);
  // El filtro avanzado, leído igual que en la página (lo que no se aplica ahí, acá tampoco).
  const advanced = await listFilterFor(viewer, entity, state.filters, { viewerId, timeZone });
  if (entity === 'tickets') {
    const { rows, total } = await listTicketsForExport(user.id, { ...ticketFilterFromState(state, viewerId), ...advanced, ownerScope: scope }, cap);
    return { ids: rows.map((r) => r.id), total };
  }
  const { rows, total } = await listLeadsView(user.id, { ...leadViewFilter(new URLSearchParams(state), viewerId), ...advanced, ownerScope: scope }, cap);
  return { ids: rows.map((r) => r.id), total };
}
