/**
 * Lines: el mismo número de WhatsApp vinculado en dos lugares (otro workspace, u
 * otra línea del mismo).
 *
 * Cada línea (groups_numbers) es su propia sesión de WhatsApp Web: una instancia
 * del gateway con su nombre, su token y su webhook (/api/groups/webhook/{id}).
 * Los eventos van siempre a la línea dueña de la instancia, nunca a otra con el
 * mismo teléfono. Vincular el número en un segundo workspace crea una segunda
 * línea con su propia sesión; si una de las dos se cae, queda una copia
 * desconectada con chats viejos mientras la otra sigue recibiendo todo, y el
 * aviso de la bandeja solo ofrecía escanear el QR otra vez.
 *
 * Regla: un número, una conexión viva. Con una línea del servidor administrado
 * (managed) cuyo teléfono ya está conectado en otra:
 *
 * - `lineElsewhere`: dónde está la otra. El nombre del workspace solo a quien es
 *   parte de él (y usa Lines ahí); a los demás, "en otro workspace". Nunca su id,
 *   sus chats ni su dueño.
 * - `moveLineHere`: la línea de acá se queda con la conexión viva y la otra se
 *   borra (sin cerrar la sesión si es la que pasa acá). Hace falta control
 *   completo de las dos (lib/groups-number-perms.ts). Los chats vuelven a entrar
 *   desde el historial que guardó el gateway (importación); lo interno de la otra
 *   (notas, etiquetas, asignaciones) no se mueve.
 * - "Dejarla donde está" es borrar la línea de acá (la ruta de siempre).
 *
 * Las líneas falsas de las pruebas comparten un teléfono (FAKE_SELF_PHONE): con
 * ese no cuentan como el mismo número.
 * Server-only.
 */
import { getDb } from './db';
import { GroupsError, deleteNumber, getNumberRow, groupsBaseUrl, providerFor, readConfig, webhookTargetFor, type NumberRow } from './groups';
import { PROVIDER_CAPS, type ConnectState, type ProviderKind } from './groups-provider';
import { FAKE_SELF_PHONE, fakeHandOver } from './groups-provider-fake';
import { fullNumberControl, numberManager, type NumberManager } from './groups-number-perms';

/** Lo que ve quien mira de la otra conexión. */
export interface LineElsewhere {
  /** Nombre del workspace donde está conectada; null si quien mira no es parte de él. */
  workspace: string | null;
  /** Es el workspace propio (personal) de quien mira: la pantalla dice "Personal". */
  personal: boolean;
  /** Puede traerla acá (control completo de las dos líneas). */
  canMove: boolean;
}

/** La persona real que mira: id, email y si tiene dos pasos (para no saltear lo que exige el otro workspace). */
export interface TwinActor {
  id: string;
  email: string;
  mfa_enabled_at?: string | null;
}

type TwinRow = Pick<NumberRow, 'id' | 'user_id' | 'provider' | 'phone' | 'status'>;

/**
 * Solo cuentan las líneas cuyo teléfono lo dice nuestro servidor (managed, y las falsas de las pruebas). En una
 * línea WAHA o Evolution propia el teléfono lo informa un servidor que elige quien la carga: con él podría
 * "conectar" cualquier número, preguntar si está vivo en otro workspace y hacer que la copia caída de su dueño
 * diga que está conectado en otro lado.
 */
const TRUSTED_PHONE = new Set<string>(['managed', 'fake']);
const qrLine = (provider: ProviderKind | string) => TRUSTED_PHONE.has(provider) && PROVIDER_CAPS[provider as ProviderKind]?.qr === true;

/** ¿Dos líneas con este teléfono son el mismo número? Sin teléfono, o el compartido de las falsas, no. */
export function twinPhone(row: Pick<NumberRow, 'provider' | 'phone'>): string {
  const phone = String(row.phone ?? '').replace(/\D/g, '');
  if (phone.length < 6 || !qrLine(row.provider)) return '';
  if (row.provider === 'fake' && phone === FAKE_SELF_PHONE) return '';
  return phone;
}

/**
 * La otra línea conectada con el mismo número (en cualquier workspace), o null. Si hubiera varias, la que se
 * actualizó último.
 */
export async function liveTwin(row: Pick<NumberRow, 'id' | 'provider' | 'phone'>): Promise<NumberRow | null> {
  const phone = twinPhone(row);
  if (!phone) return null;
  const rows = (await getDb()
    .prepare("SELECT * FROM groups_numbers WHERE phone = ? AND id <> ? AND status = 'connected' ORDER BY updated_at DESC LIMIT 5")
    .all(phone, row.id)) as NumberRow[];
  return rows.find((r) => twinPhone(r) === phone) ?? null;
}

interface WorkspaceAccess {
  name: string;
  personal: boolean;
  manager: NumberManager;
}

/**
 * Qué puede `actor` en el workspace cuyos datos cuelgan de `ownerId`: null si no es parte (o es guest, o no tiene
 * Lines, o el workspace exige dos pasos o SSO y esta persona no los cumple).
 */
export async function workspaceAccess(ownerId: string, actor: TwinActor): Promise<WorkspaceAccess | null> {
  const { ensureWorkspace, getMembership, teamKeyed, workspaceModeOf, canUseApp } = await import('./workspace');
  if (ownerId === actor.id) {
    const own = await ensureWorkspace(actor.id);
    const manager = numberManager({ id: actor.id, role: 'owner', apps: '*', caps: [] });
    return { name: own.name, personal: teamKeyed(own) || workspaceModeOf(own) === 'personal', manager };
  }
  const teams = (await getDb()
    .prepare(
      `SELECT t.* FROM teams t JOIN team_members m ON m.team_id = t.id
       WHERE t.owner_id = ? AND m.user_id = ? AND m.role != 'guest' ORDER BY t.created_at ASC, t.id ASC LIMIT 1`,
    )
    .all(ownerId, actor.id)) as Array<import('./schema/types').TeamRow>;
  const team = teams[0];
  if (!team) return null;
  const membership = await getMembership(team, actor.id);
  if (!membership || membership.role === 'guest') return null;
  if (team.require_mfa && !actor.mfa_enabled_at) return null;
  const { ssoRequiredFor } = await import('@/ee/lib/license');
  if (ssoRequiredFor(team, actor, null)) return null;
  if (!canUseApp(membership, 'groups')) return null;
  const manager = numberManager({ id: ownerId, role: membership.role, apps: membership.apps, caps: membership.caps, actingUser: { id: actor.id } as never });
  return { name: team.name, personal: false, manager };
}

/**
 * Dónde está conectado el número de esta línea, visto por `actor`. `hereControl`: tiene control completo de la
 * línea de acá (sin eso no la puede mover, aunque administre la otra).
 */
export async function lineElsewhere(row: Pick<NumberRow, 'id' | 'provider' | 'phone'>, actor: TwinActor, hereControl: boolean): Promise<LineElsewhere | null> {
  const twin = await liveTwin(row);
  if (!twin) return null;
  return describeTwin(twin, actor, hereControl);
}

async function describeTwin(twin: TwinRow & Pick<NumberRow, 'owner_id'>, actor: TwinActor, hereControl: boolean): Promise<LineElsewhere> {
  const access = await workspaceAccess(twin.user_id, actor).catch(() => null);
  if (!access) return { workspace: null, personal: false, canMove: false };
  return { workspace: access.name, personal: access.personal, canMove: hereControl && fullNumberControl(access.manager, twin) };
}

/** Lo mismo para la lista de líneas caídas de la bandeja (una consulta por línea caída; casi siempre ninguna). */
export async function withElsewhere<T extends { id: string; provider?: string; phone: string; owner_id?: string | null }>(
  rows: T[],
  actor: TwinActor,
  hereControl: (row: T) => boolean,
): Promise<Array<Omit<T, 'owner_id' | 'provider'> & { elsewhere?: LineElsewhere }>> {
  return Promise.all(
    rows.map(async (r) => {
      const { owner_id: _o, provider, ...rest } = r;
      void _o;
      const elsewhere = provider ? await lineElsewhere({ id: r.id, provider: provider as ProviderKind, phone: r.phone }, actor, hereControl(r)).catch(() => null) : null;
      return elsewhere ? { ...rest, elsewhere } : rest;
    }),
  );
}

/**
 * Trae acá la conexión viva del número. La línea `id` (de `ws`) se queda conectada y la otra se borra:
 *
 * - Si la de acá ya está conectada (se acaba de vincular), la otra se desconecta y se borra con su sesión.
 * - Si la de acá está caída, toma la sesión viva de la otra (instancia, token y webhook), la otra se borra sin
 *   cerrar esa sesión, y se vuelve a importar el historial del gateway para traer los chats.
 *
 * Exige control completo de las dos líneas (`hereControl` lo decide la ruta para la de acá).
 */
export async function moveLineHere(ws: string, id: string, actor: TwinActor, opts: { hereControl: boolean; origin?: string | null }): Promise<ConnectState> {
  const row = await getNumberRow(ws, id);
  if (!row) throw new GroupsError('not_found', 404);
  const twin = await liveTwin(row);
  if (!twin) throw new GroupsError('line_not_elsewhere', 409);
  const info = await describeTwin(twin, actor, opts.hereControl);
  if (!info.canMove) throw new GroupsError('forbidden', 403);

  if (row.status === 'connected') {
    // Las dos vivas: queda la de acá y la otra se cierra y se borra.
    await deleteNumber(twin.user_id, twin.id);
    return { status: 'connected', phone: row.phone || undefined };
  }

  // La de acá está caída: toma la sesión de la otra. Primero se cierra la suya (vieja, sin uso), si es otra sesión.
  const sameSession = row.provider === twin.provider && JSON.stringify(readConfig(row)) === JSON.stringify(readConfig(twin));
  if (!sameSession) await retireSession(row);
  const now = new Date().toISOString();
  const moved = await getDb()
    .prepare(
      `UPDATE groups_numbers SET provider = ?, config = ?, status = 'connected', phone = ?, last_error = '', archive_sync_error = '', archive_health = '',
         status_since = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
    )
    .run(twin.provider, twin.config, twin.phone, now, now, row.id, ws);
  if (moved.changes === 0) throw new GroupsError('not_found', 404);
  if (twin.provider === 'fake') fakeHandOver(twin.id, row.id);
  const updated = (await getNumberRow(ws, id)) as NumberRow;
  // El gateway avisa ahora a esta línea (su id y su secreto).
  const provider = providerFor(updated);
  if (provider.setWebhook) {
    const target = webhookTargetFor(updated, groupsBaseUrl(opts.origin));
    await provider.setWebhook(target.url, target.headers).catch(() => null);
  }
  await deleteNumber(twin.user_id, twin.id, { keepSession: true });
  // Los chats y mensajes que la otra recibió vuelven a entrar desde el gateway (lo que ya está no se duplica).
  const { queueImport, kickImport } = await import('./groups-import');
  if (await queueImport(updated, { restart: true }).catch(() => false)) await kickImport(updated.id).catch(() => null);
  return { status: 'connected', phone: updated.phone || undefined };
}

/** Cierra la sesión vieja de una línea que va a tomar otra (si falla, se reintenta o queda sin uso). */
async function retireSession(row: NumberRow): Promise<void> {
  if (row.provider === 'managed') {
    const { deleteManagedInstance, queueManagedDelete } = await import('./groups-provider-managed');
    const session = String(readConfig(row).session ?? '');
    if (!session) return;
    await deleteManagedInstance(session).catch(() => queueManagedDelete(session).catch(() => null));
    return;
  }
  if (row.provider === 'fake') return;
  try {
    await providerFor(row).disconnect();
  } catch {
    // Sin proveedor válido no hay sesión que cerrar.
  }
}
