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
 * En el MISMO workspace (la línea se cayó y alguien escaneó el QR en una línea
 * nueva en vez de "Reconectar"), las dos se UNEN en vez de borrar una: la de acá
 * (la de antes, con su nombre, su acceso y su configuración) toma la sesión y los
 * chats de la otra pasan a ella con todo lo suyo (mergeLineInto). Desde la línea
 * nueva, ya conectada, `olderTwins` dice qué línea anterior tenía el número.
 *
 * Las líneas falsas de las pruebas comparten un teléfono (FAKE_SELF_PHONE): con
 * ese no cuentan como el mismo número.
 * Server-only.
 */
import { dbBatch, getDb, type BatchStatement } from './db';
import { MERGE_PAIRS_DDL, TEAM_FOLDERS_TABLE_SQL, mergeStatements, newRunId } from './wa-dedupe';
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
  /** La otra línea es de este mismo workspace: se unen en vez de borrar una. */
  sameWorkspace?: boolean;
  /** Su nombre (solo en el mismo workspace y a quien puede unirlas). */
  line?: string;
}

/** Una línea anterior del mismo número en este workspace, caída (la nueva ofrece unirla). */
export interface OlderLine {
  id: string;
  name: string;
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
export async function liveTwin(row: Pick<NumberRow, 'id' | 'provider' | 'phone'> & { user_id?: string }, twinId?: string): Promise<NumberRow | null> {
  const phone = twinPhone(row);
  if (!phone) return null;
  // Primero la del mismo workspace (esas se unen); `twinId`: una en particular (la que pidió unir la pantalla).
  const rows = (await getDb()
    .prepare(
      `SELECT * FROM groups_numbers WHERE phone = ? AND id <> ? AND status = 'connected'${twinId ? ' AND id = ?' : ''}
       ORDER BY (user_id = ?) DESC, updated_at DESC LIMIT 5`,
    )
    .all(...[phone, row.id, ...(twinId ? [twinId] : []), row.user_id ?? ''])) as NumberRow[];
  return rows.find((r) => twinPhone(r) === phone) ?? null;
}

/**
 * Las líneas anteriores de este número en el mismo workspace, caídas: la línea nueva (recién vinculada) ofrece
 * unirlas. Solo las que `canMerge` deja (control completo de las dos).
 */
export async function olderTwins(row: Pick<NumberRow, 'id' | 'user_id' | 'provider' | 'phone' | 'status'>, canMerge: (other: NumberRow) => boolean): Promise<OlderLine[]> {
  if (row.status !== 'connected') return [];
  const phone = twinPhone(row);
  if (!phone) return [];
  const rows = (await getDb()
    .prepare("SELECT * FROM groups_numbers WHERE user_id = ? AND phone = ? AND id <> ? AND status <> 'connected' ORDER BY created_at LIMIT 5")
    .all(row.user_id, phone, row.id)) as NumberRow[];
  return rows.filter((r) => twinPhone(r) === phone && canMerge(r)).map((r) => ({ id: r.id, name: r.name }));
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
export async function lineElsewhere(row: Pick<NumberRow, 'id' | 'provider' | 'phone'> & { user_id?: string }, actor: TwinActor, hereControl: boolean): Promise<LineElsewhere | null> {
  const twin = await liveTwin(row);
  if (!twin) return null;
  return describeTwin(twin, actor, hereControl, row.user_id);
}

async function describeTwin(twin: TwinRow & Pick<NumberRow, 'owner_id' | 'name'>, actor: TwinActor, hereControl: boolean, hereWs?: string): Promise<LineElsewhere> {
  const access = await workspaceAccess(twin.user_id, actor).catch(() => null);
  if (!access) return { workspace: null, personal: false, canMove: false };
  const canMove = hereControl && fullNumberControl(access.manager, twin);
  const same = !!hereWs && twin.user_id === hereWs;
  return { workspace: access.name, personal: access.personal, canMove, ...(same ? { sameWorkspace: true, ...(canMove ? { line: twin.name } : {}) } : {}) };
}

/** Lo mismo para la lista de líneas caídas de la bandeja (una consulta por línea caída; casi siempre ninguna). */
export async function withElsewhere<T extends { id: string; provider?: string; phone: string; owner_id?: string | null }>(
  rows: T[],
  actor: TwinActor,
  hereControl: (row: T) => boolean,
  ws?: string,
): Promise<Array<Omit<T, 'owner_id' | 'provider'> & { elsewhere?: LineElsewhere }>> {
  return Promise.all(
    rows.map(async (r) => {
      const { owner_id: _o, provider, ...rest } = r;
      void _o;
      const elsewhere = provider ? await lineElsewhere({ id: r.id, provider: provider as ProviderKind, phone: r.phone, user_id: ws }, actor, hereControl(r)).catch(() => null) : null;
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
export async function moveLineHere(
  ws: string,
  id: string,
  actor: TwinActor,
  opts: { hereControl: boolean; origin?: string | null; twinId?: string },
): Promise<ConnectState> {
  const row = await getNumberRow(ws, id);
  if (!row) throw new GroupsError('not_found', 404);
  const twin = await liveTwin(row, opts.twinId);
  if (!twin) throw new GroupsError('line_not_elsewhere', 409);
  const info = await describeTwin(twin, actor, opts.hereControl, ws);
  if (!info.canMove) throw new GroupsError('forbidden', 403);
  // En el mismo workspace los chats de la otra se unen a esta en vez de borrarse con ella.
  const same = twin.user_id === ws;

  if (row.status === 'connected') {
    // Las dos vivas: queda la de acá y la otra se cierra y se borra.
    if (same) await mergeLineInto(twin, row);
    await deleteNumber(twin.user_id, twin.id);
    if (same) await mergeSamePeople(row.id);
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
  if (same) await mergeLineInto(twin, updated);
  await deleteNumber(twin.user_id, twin.id, { keepSession: true });
  if (same) await mergeSamePeople(updated.id);
  // Los chats y mensajes que la otra recibió vuelven a entrar desde el gateway (lo que ya está no se duplica).
  const { queueImport, kickImport } = await import('./groups-import');
  if (await queueImport(updated, { restart: true }).catch(() => false)) await kickImport(updated.id).catch(() => null);
  return { status: 'connected', phone: updated.phone || undefined };
}

/**
 * Después de unir: la misma persona puede haber quedado con dos chats si una línea la tenía por teléfono y la otra
 * por su id anónimo de WhatsApp (lid). Con la libreta de las dos ya junta, se juntan esos chats (lib/wa-dedupe-run.ts,
 * nunca tira).
 */
async function mergeSamePeople(lineId: string): Promise<void> {
  const { mergeLidChats } = await import('./wa-dedupe-run');
  await mergeLidChats('lines', lineId, { all: true });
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

/**
 * Une la línea `from` a `into` (las dos del mismo workspace y del mismo número): cada chat de `from` que también
 * está en `into` (mismo id de WhatsApp) se junta con ese, con sus mensajes, etiquetas, notas, tickets, tareas y
 * carpetas, sin repetir mensajes (lib/wa-dedupe.ts); los demás chats pasan tal cual. También pasan la libreta, los
 * stickers, quién tiene acceso, los envíos y las reglas. `into` se queda con su nombre y su configuración; si
 * cualquiera de las dos era restringida, queda restringida. Todo en una transacción. `from` queda vacía, para
 * borrarla después.
 */
export async function mergeLineInto(from: Pick<NumberRow, 'id' | 'user_id'>, into: Pick<NumberRow, 'id' | 'user_id'>): Promise<{ merged: number; moved: number }> {
  if (from.user_id !== into.user_id || from.id === into.id) throw new GroupsError('forbidden', 403);
  const run = newRunId();
  const teamFolders = Boolean(await getDb().prepare(TEAM_FOLDERS_TABLE_SQL).get());
  const { stmts, at } = mergeStatements('lines', run, { agentLinks: true, chatFolders: true, teamFolders });
  const f = from.id;
  const i = into.id;
  const head: BatchStatement[] = [
    { sql: MERGE_PAIRS_DDL, args: [] },
    {
      sql: `INSERT OR IGNORE INTO wa_merge_pairs (run, app, scope, loser, survivor, jid, phone)
        SELECT ?, 'lines', s.number_id, l.id, s.id, l.provider_chat_id, COALESCE(l.phone, '')
        FROM groups_chats l JOIN groups_chats s ON s.number_id = ? AND s.user_id = l.user_id AND s.provider_chat_id = l.provider_chat_id
        WHERE l.number_id = ? AND l.provider_chat_id IS NOT NULL AND l.provider_chat_id <> ''`,
      args: [run, i, f],
    },
  ];
  const lineScoped = (table: string, col: string, extra = '') => ({ sql: `UPDATE OR IGNORE ${table} SET ${col} = ? WHERE ${col} = ?${extra}`, args: [i, f] });
  const tail: BatchStatement[] = [
    // Los mensajes de los chats que se juntaron ya están en el de `into`; ahora todos dicen su línea. Un id de
    // WhatsApp que `into` ya tiene en otro chat es el mismo mensaje: el repetido se va.
    { sql: 'UPDATE OR IGNORE groups_messages SET number_id = ? WHERE number_id = ?', args: [i, f] },
    { sql: 'DELETE FROM groups_messages WHERE number_id = ?', args: [f] },
    { sql: 'UPDATE groups_chats SET number_id = ? WHERE number_id = ?', args: [i, f] },
    lineScoped('groups_number_access', 'number_id'),
    { sql: "UPDATE groups_numbers SET visibility = 'restricted' WHERE id = ? AND EXISTS (SELECT 1 FROM groups_numbers o WHERE o.id = ? AND o.visibility = 'restricted')", args: [i, f] },
    // La libreta: si `into` conoce a alguien solo por teléfono (o solo por lid) y `from` tiene el par, `into` lo
    // completa (el par es lo que deja juntar después sus dos chats). Lo que `into` no tiene pasa tal cual.
    {
      sql: `UPDATE wa_contacts SET lid = (SELECT f.lid FROM wa_contacts f WHERE f.app = 'lines' AND f.account_id = ? AND f.phone = wa_contacts.phone AND f.lid <> '')
        WHERE app = 'lines' AND account_id = ? AND phone <> '' AND lid = ''
          AND EXISTS (SELECT 1 FROM wa_contacts f WHERE f.app = 'lines' AND f.account_id = ? AND f.phone = wa_contacts.phone AND f.lid <> ''
            AND NOT EXISTS (SELECT 1 FROM wa_contacts o WHERE o.app = 'lines' AND o.account_id = ? AND o.lid = f.lid))`,
      args: [f, i, f, i],
    },
    {
      sql: `UPDATE wa_contacts SET phone = (SELECT f.phone FROM wa_contacts f WHERE f.app = 'lines' AND f.account_id = ? AND f.lid = wa_contacts.lid AND f.phone <> '')
        WHERE app = 'lines' AND account_id = ? AND lid <> '' AND phone = ''
          AND EXISTS (SELECT 1 FROM wa_contacts f WHERE f.app = 'lines' AND f.account_id = ? AND f.lid = wa_contacts.lid AND f.phone <> ''
            AND NOT EXISTS (SELECT 1 FROM wa_contacts o WHERE o.app = 'lines' AND o.account_id = ? AND o.phone = f.phone))`,
      args: [f, i, f, i],
    },
    lineScoped('wa_contacts', 'account_id', " AND app = 'lines'"),
    lineScoped('wa_stickers', 'line_id', " AND app = 'lines'"),
    lineScoped('wa_history_gaps', 'account_id', " AND app = 'lines'"),
    lineScoped('wa_history_fetch', 'account_id', " AND app = 'lines'"),
    lineScoped('wa_archive_pending', 'account_id', " AND app = 'lines'"),
    lineScoped('wa_event_waiting', 'account_id', " AND app = 'lines'"),
    lineScoped('groups_auto_replies', 'number_id'),
    { sql: 'UPDATE groups_broadcasts SET number_id = ? WHERE number_id = ?', args: [i, f] },
    { sql: 'UPDATE groups_recurring SET number_id = ? WHERE number_id = ?', args: [i, f] },
    { sql: 'UPDATE groups_assign_rules SET number_id = ? WHERE number_id = ?', args: [i, f] },
  ];
  const moveAt = head.length + stmts.length + 2;
  const res = await dbBatch([...head, ...stmts, ...tail]);
  return { merged: res[head.length + at.merged]?.changes ?? 0, moved: res[moveAt]?.changes ?? 0 };
}
