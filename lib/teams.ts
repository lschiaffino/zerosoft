import { getDb, isWriteBlocked, type TeamInviteRow, type TeamRow, type UserRow } from './db';
import { cleanLine, ensureWorkspace, getMembership, parseApps, serializeApps, teamKeyed, type AppAccess } from './workspace';
import { describeApps } from './app-access-label';
import { parseCapabilities, serializeCapabilities, type Capability } from './capabilities';
import { isE2eTestEnv } from './e2e-env';

/**
 * Teams: el workspace de un owner compartido con su gente (ver lib/workspace.ts).
 * Los datos viven bajo el user_id del owner; un miembro con active_team_id
 * apuntando al equipo opera "como" el owner (lib/session.ts → getCurrentUser).
 */

export const INVITE_TTL_DAYS = 14;

// ---------- Roles ----------

/**
 * owner: dueño del workspace. admin: gestiona miembros y configuración.
 * member: usa las apps. guest: solo lo que le comparten (no entra al workspace).
 */
export type TeamRole = 'owner' | 'admin' | 'member' | 'guest';
const ROLE_RANK: Record<TeamRole, number> = { guest: -1, member: 0, admin: 1, owner: 2 };

export function normalizeRole(role: string | null | undefined): TeamRole {
  return role === 'owner' || role === 'admin' || role === 'guest' ? role : 'member';
}

export function roleAtLeast(role: TeamRole, min: TeamRole): boolean {
  return (ROLE_RANK[role] ?? 0) >= ROLE_RANK[min];
}

export async function getMemberRole(teamId: string, userId: string): Promise<TeamRole | null> {
  const team = await getTeamById(teamId);
  if (!team) return null;
  if (team.owner_id === userId) return 'owner';
  const row = (await getDb()
    .prepare('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?')
    .get(teamId, userId)) as { role: string } | undefined;
  return row ? normalizeRole(row.role) : null;
}

/** Cambia el rol de una persona (nunca al owner, ni a 'owner'). */
export async function setMemberRole(teamId: string, userId: string, role: 'admin' | 'member' | 'guest'): Promise<boolean> {
  const before = (await getDb().prepare('SELECT role FROM team_members WHERE team_id = ? AND user_id = ?').get(teamId, userId)) as
    | { role: string }
    | undefined;
  const res = await getDb()
    .prepare("UPDATE team_members SET role = ? WHERE team_id = ? AND user_id = ? AND role != 'owner'")
    .run(role, teamId, userId);
  // Sus conjuntos de permisos son de cuando era member: no vuelven solos.
  if (res.changes > 0 && role !== 'member') await (await import('./permission-sets')).removePersonFromSets(teamId, userId);
  if (res.changes > 0 && role === 'admin') {
    // Un admin tiene todo por su rol: lo guardado de antes no vuelve si después pasa a member.
    await getDb().prepare("UPDATE team_members SET capabilities = '[]' WHERE team_id = ? AND user_id = ?").run(teamId, userId);
  }
  if (res.changes > 0 && role === 'guest') {
    // Un guest no tiene capacidades: no quedan guardadas para cuando vuelva a ser member.
    await getDb().prepare("UPDATE team_members SET capabilities = '[]' WHERE team_id = ? AND user_id = ?").run(teamId, userId);
    // Pasar a guest saca a la persona del workspace: mismas limpiezas que al sacarla.
    const team = await getTeamById(teamId);
    if (team) {
      const { personRemoved } = await import('./workspace-lifecycle');
      await personRemoved({ ownerId: team.owner_id, teamId, userId, keepShares: true });
    }
  }
  if (res.changes > 0 && before?.role === 'guest' && role !== 'guest') await promotedToMember(teamId, userId, role);
  if (res.changes > 0) await boardAccessChanged(teamId);
  return res.changes > 0;
}

/** Un guest que pasa a member o admin entra al workspace: corren los pasos de "persona se unió". */
async function promotedToMember(teamId: string, userId: string, role: string): Promise<void> {
  const team = await getTeamById(teamId);
  if (!team || team.owner_id === userId) return;
  forgetPersonalSpaceCache(userId);
  const { personJoined } = await import('./workspace-lifecycle');
  await personJoined({ ownerId: team.owner_id, teamId, userId, role });
  // Volver a ser del equipo lo lleva de vuelta, salvo que ya esté trabajando en otro workspace ajeno.
  await getDb().prepare('UPDATE users SET active_team_id = ? WHERE id = ? AND active_team_id IS NULL').run(teamId, userId);
}

/**
 * Aviso a las conexiones en vivo de Board del workspace (board_id '*'): cada
 * una revalida su acceso ya, así quien salió del team o perdió el rol deja de
 * recibir al instante. Directo a la tabla para no importar Board desde acá.
 */
async function boardAccessChanged(teamId: string): Promise<void> {
  try {
    const team = await getTeamById(teamId);
    if (!team) return;
    await getDb()
      .prepare("INSERT INTO board_events (board_id, workspace_id, socket_id, kind, payload, created_at) VALUES ('*', ?, 'server', 'access', '{}', ?)")
      .run(team.owner_id, new Date().toISOString());
  } catch {
    /* sin Board: nada que avisar */
  }
}

/**
 * Saca las capacidades de apps que la persona ya no tiene, y las que quedaron
 * guardadas de apps que recién recibe (son de antes: darle la app no las prende).
 */
async function pruneCapabilities(teamId: string, userId: string, apps: AppAccess, before: AppAccess): Promise<void> {
  const caps = await getMemberCapabilities(teamId, userId);
  if (!caps.length) return;
  const { capabilityDef } = await import('./capabilities');
  const has = (list: AppAccess, a: string) => list === '*' || (list as string[]).includes(a);
  const keep = caps.filter((c) => {
    const app = capabilityDef(c).app;
    return has(apps, app) && has(before, app);
  });
  if (keep.length !== caps.length) await setMemberCapabilities(teamId, userId, keep);
}

/** Capacidades guardadas de una persona (lib/capabilities.ts). Vacío si no es parte o es el owner. */
export async function getMemberCapabilities(teamId: string, userId: string): Promise<Capability[]> {
  const row = (await getDb().prepare('SELECT * FROM team_members WHERE team_id = ? AND user_id = ?').get(teamId, userId)) as
    | { capabilities?: string | null }
    | undefined;
  return parseCapabilities(row?.capabilities);
}

/**
 * Guarda las capacidades de una persona (nunca del owner). La sesión las lee
 * de la base en cada pedido, así que quitar una corta el acceso en el próximo
 * pedido, sin esperar a que la persona vuelva a entrar.
 */
export async function setMemberCapabilities(teamId: string, userId: string, caps: readonly string[]): Promise<boolean> {
  const res = await getDb()
    .prepare("UPDATE team_members SET capabilities = ? WHERE team_id = ? AND user_id = ? AND role != 'owner'")
    .run(serializeCapabilities(caps), teamId, userId);
  return res.changes > 0;
}

/** Acceso por app de una persona ('*' o lista). */
export async function setMemberApps(
  teamId: string,
  userId: string,
  apps: AppAccess | readonly string[],
  opts: {
    /** Solo si sigue con este rol (un cambio delegado no toca a quien un admin subió en el medio). */
    onlyRole?: 'member';
    /** Compare-and-set: solo si sus apps siguen siendo estas (dos cambios a la vez no se pisan). */
    expect?: AppAccess;
  } = {},
): Promise<boolean> {
  const db = getDb();
  const prior = (await db.prepare('SELECT apps FROM team_members WHERE team_id = ? AND user_id = ?').get(teamId, userId)) as { apps: string | null } | undefined;
  let res: { changes: number };
  if (opts.expect !== undefined) {
    const row = (await db.prepare('SELECT apps, role FROM team_members WHERE team_id = ? AND user_id = ?').get(teamId, userId)) as { apps: string | null; role: string } | undefined;
    if (!row || row.role === 'owner' || (opts.onlyRole && row.role !== opts.onlyRole)) return false;
    if (serializeApps(parseApps(row.apps)) !== serializeApps(opts.expect)) return false;
    res = await db
      .prepare('UPDATE team_members SET apps = ? WHERE team_id = ? AND user_id = ? AND role = ? AND apps IS ?')
      .run(serializeApps(apps), teamId, userId, row.role, row.apps);
  } else if (opts.onlyRole) {
    res = await db.prepare('UPDATE team_members SET apps = ? WHERE team_id = ? AND user_id = ? AND role = ?').run(serializeApps(apps), teamId, userId, opts.onlyRole);
  } else {
    res = await db.prepare("UPDATE team_members SET apps = ? WHERE team_id = ? AND user_id = ? AND role != 'owner'").run(serializeApps(apps), teamId, userId);
  }
  // Las capacidades de una app que ya no tiene se borran: volver a darle la app no se las devuelve.
  if (res.changes > 0) await pruneCapabilities(teamId, userId, parseApps(serializeApps(apps)), prior ? parseApps(prior.apps) : []);
  if (res.changes > 0) {
    await boardAccessChanged(teamId);
    // Las conexiones abiertas de Talk revalidan ya (si perdió Talk, se cortan).
    const team = await getTeamById(teamId);
    if (team) {
      // Social: si perdió la app, lo que dejó programado vuelve a aprobación.
      const { personHasSocialApp, pauseAuthorPosts } = await import('./social');
      if (!(await personHasSocialApp(team.owner_id, userId).catch(() => true))) {
        await pauseAuthorPosts(team.owner_id, userId, { reason: 'author_app' }).catch(() => undefined);
      }
      // Hiring: si perdió la app, lo que le tocaba aprobar pasa a otra persona.
      const hiringAccess = await (await import('./api-auth')).personAppAccess(team.owner_id, userId).catch(() => null);
      if (hiringAccess && hiringAccess.apps !== '*' && !hiringAccess.apps.includes('hiring')) {
        await (await import('./hiring/approvals')).reassignApprover(team.owner_id, userId).catch(() => undefined);
      }
      const { emitTalkEvent } = await import('./talk');
      await emitTalkEvent(team.owner_id, 'access', { userId, payload: { change: 'apps' } }).catch(() => undefined);
      // Si perdió Talk, el push sin entregar de este workspace no debe mostrar ese texto.
      const { isWorkspacePerson } = await import('./talk');
      if (!(await isWorkspacePerson(team.owner_id, userId).catch(() => true))) {
        await getDb()
          .prepare("DELETE FROM groups_notifications WHERE person_id = ? AND url LIKE '/app/talk/%' AND (user_id = ? OR url LIKE ? OR url LIKE ?)")
          .run(userId, team.owner_id, `%?w=${encodeURIComponent(team.owner_id)}&%`, `%&w=${encodeURIComponent(team.owner_id)}&%`)
          .catch(() => undefined);
      }
      // Si ahora tiene el CRM, reclama los registros importados que lo esperaban.
      const { personAppsChanged } = await import('./workspace-lifecycle');
      await personAppsChanged({ ownerId: team.owner_id, teamId, userId });
    }
  }
  return res.changes > 0;
}

export async function getTeamById(id: string): Promise<TeamRow | null> {
  const row = (await getDb().prepare('SELECT * FROM teams WHERE id = ?').get(id)) as TeamRow | undefined;
  return row ?? null;
}

/** Teams que posee un usuario (el más viejo es la ficha del workspace). */
export async function listOwnedTeams(userId: string): Promise<TeamRow[]> {
  return (await getDb()
    .prepare('SELECT * FROM teams WHERE owner_id = ? ORDER BY created_at ASC, id ASC')
    .all(userId)) as TeamRow[];
}

/** Teams donde el usuario es member (no owner, no guest). */
export async function listMemberTeams(userId: string): Promise<Array<TeamRow & { owner_email: string }>> {
  return (await getDb()
    .prepare(
      `SELECT t.*, u.email AS owner_email
       FROM teams t
       JOIN team_members m ON m.team_id = t.id
       JOIN users u ON u.id = t.owner_id
       WHERE m.user_id = ? AND t.owner_id != ? AND m.role != 'guest'
       ORDER BY t.created_at ASC`,
    )
    .all(userId, userId)) as Array<TeamRow & { owner_email: string }>;
}

/**
 * El último workspace ajeno al que la persona entró por invitación o dominio
 * (cualquier rol, también guest), o null. El onboarding lo usa para dar la
 * versión corta a quien llegó invitado, sin depender de ?invited=1.
 */
export async function joinedWorkspace(userId: string): Promise<{ id: string; name: string; role: string } | null> {
  const row = (await getDb()
    .prepare(
      `SELECT t.id, t.name, m.role FROM team_members m JOIN teams t ON t.id = m.team_id
       WHERE m.user_id = ? AND t.owner_id != ? ORDER BY m.created_at DESC, t.id LIMIT 1`,
    )
    .get(userId, userId)) as { id: string; name: string; role: string } | undefined;
  return row ?? null;
}

/** Workspaces donde la persona es guest (no van al switcher: un guest no entra). */
export async function listGuestWorkspaces(userId: string): Promise<Array<{ id: string; name: string }>> {
  return (await getDb()
    .prepare(
      `SELECT t.id, t.name FROM team_members m JOIN teams t ON t.id = m.team_id
       WHERE m.user_id = ? AND m.role = 'guest' AND t.owner_id != ? ORDER BY t.name COLLATE NOCASE, t.id`,
    )
    .all(userId, userId)) as Array<{ id: string; name: string }>;
}

/**
 * Crea un equipo aparte del owner (como antes de 128: sus datos de Track y
 * Chat cuelgan de su id). La app ya no lo usa para "crear un equipo": eso es
 * poner la ficha en modo equipo (lib/workspace.ts → updateWorkspace).
 */
export async function createTeam(ownerId: string, name: string): Promise<TeamRow> {
  const id = crypto.randomUUID();
  const trimmed = cleanLine(name) || 'My team';
  await getDb()
    .prepare("INSERT INTO teams (id, name, owner_id, keyed_by, use_mode) VALUES (?, ?, ?, 'team', 'team')")
    .run(id, trimmed, ownerId);
  await getDb()
    .prepare("INSERT OR IGNORE INTO team_members (team_id, user_id, role) VALUES (?, ?, 'owner')")
    .run(id, ownerId);
  return (await getTeamById(id))!;
}

/** ¿Es parte del equipo? (cualquier rol, guest incluido). */
export async function isMember(teamId: string, userId: string): Promise<boolean> {
  const row = await getDb().prepare('SELECT 1 AS x FROM team_members WHERE team_id = ? AND user_id = ?').get(teamId, userId);
  return row !== undefined;
}

/** ¿Es persona del equipo con acceso al workspace (owner, admin o member; no guest)? */
export async function isActiveMember(teamId: string, userId: string): Promise<boolean> {
  const row = await getDb()
    .prepare("SELECT 1 AS x FROM team_members WHERE team_id = ? AND user_id = ? AND role != 'guest'")
    .get(teamId, userId);
  if (row) return true;
  return Boolean(await getDb().prepare('SELECT 1 AS x FROM teams WHERE id = ? AND owner_id = ?').get(teamId, userId));
}

export interface TeamMemberInfo {
  user_id: string;
  role: string;
  email: string;
  name: string | null;
  created_at: string;
}

/** Personas del equipo (sin guests salvo que se pidan): pickers de asignación, menciones, hosts. */
export async function listMembers(teamId: string, opts: { includeGuests?: boolean } = {}): Promise<TeamMemberInfo[]> {
  return (await getDb()
    .prepare(
      `SELECT m.user_id, m.role, m.created_at, u.email, u.name
       FROM team_members m JOIN users u ON u.id = m.user_id
       WHERE m.team_id = ? ${opts.includeGuests ? '' : "AND m.role != 'guest'"}
       ORDER BY m.role = 'owner' DESC, m.created_at ASC`,
    )
    .all(teamId)) as TeamMemberInfo[];
}

export async function addMember(
  teamId: string,
  userId: string,
  role = 'member',
  opts: { apps?: AppAccess | readonly string[]; invitedBy?: string | null } = {},
): Promise<void> {
  const res = await getDb()
    .prepare('INSERT OR IGNORE INTO team_members (team_id, user_id, role, apps, invited_by) VALUES (?, ?, ?, ?, ?)')
    .run(teamId, userId, role, serializeApps(opts.apps ?? '*'), opts.invitedBy ?? null);
  if (res.changes === 0) return;
  forgetPersonalSpaceCache(userId);
  // Una ficha vieja de "quitado" ya no vale: lo que manda es lo de ahora.
  await getDb()
    .prepare('DELETE FROM workspace_removed_members WHERE team_id = ? AND user_id = ?')
    .run(teamId, userId)
    .catch(() => undefined);
  // Hook "persona se unió" (lib/workspace-lifecycle.ts): cada app engancha lo suyo ahí.
  const team = await getTeamById(teamId);
  if (team && team.owner_id !== userId) {
    const { personJoined } = await import('./workspace-lifecycle');
    await personJoined({ ownerId: team.owner_id, teamId, userId, role });
  }
}

/**
 * Saca a una persona del equipo y le corta el acceso en todas las apps (ver
 * lib/workspace-lifecycle.ts). El owner no se puede sacar.
 */
export async function removeMember(teamId: string, userId: string): Promise<void> {
  const team = await getTeamById(teamId);
  if (!team || team.owner_id === userId) return;
  await getDb().prepare("DELETE FROM team_members WHERE team_id = ? AND user_id = ? AND role != 'owner'").run(teamId, userId);
  // Sus conjuntos de permisos no lo esperan: si vuelve, un admin se los da de nuevo.
  await (await import('./permission-sets')).removePersonFromSets(teamId, userId);
  await boardAccessChanged(teamId);
  const { personRemoved } = await import('./workspace-lifecycle');
  await personRemoved({ ownerId: team.owner_id, teamId, userId });
}

// ---------- Invites ----------

export type InviteRole = 'admin' | 'member' | 'guest';

export function normalizeInviteRole(role: unknown): InviteRole {
  return role === 'admin' || role === 'guest' ? role : 'member';
}

function newToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Buffer.from(bytes).toString('base64url');
}

/**
 * Crea una invitación por email. Si ya hay una pendiente y vigente para ese
 * email en el equipo, la actualiza (rol, apps, equipos) y devuelve esa: un
 * solo link vivo por persona.
 */
export async function createInvite(
  teamId: string,
  email: string,
  invitedBy: string,
  opts: { role?: InviteRole; apps?: AppAccess | readonly string[]; groupIds?: string[]; locale?: string; anyEmail?: boolean; delegated?: boolean } = {},
): Promise<TeamInviteRow> {
  const db = getDb();
  const clean = email.trim().toLowerCase().slice(0, 254);
  const role = normalizeInviteRole(opts.role);
  const apps = serializeApps(opts.apps ?? '*');
  const groups = JSON.stringify([...new Set((opts.groupIds ?? []).filter((g) => typeof g === 'string'))].slice(0, 50));
  const locale = opts.locale === 'es' || opts.locale === 'pt' ? opts.locale : 'en';
  const expires = new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000).toISOString();
  // Sin email es un link de invitación (de un solo uso): cada uno es nuevo.
  const pending = !clean
    ? undefined
    : ((await db
        .prepare("SELECT * FROM team_invites WHERE team_id = ? AND email = ? AND status = 'pending' AND kind = 'invite' ORDER BY created_at DESC LIMIT 1")
        .get(teamId, clean)) as TeamInviteRow | undefined);
  // Un link sin email nunca es de admin: lo podría abrir cualquiera.
  if (!clean && role === 'admin') throw new Error('admin_link');
  // Una invitación de admin solo se acepta con el email invitado.
  const anyEmail = opts.anyEmail && role !== 'admin' ? 1 : 0;
  // Una invitación delegada nunca es de admin ni trae equipos (lo cuida también la ruta).
  const delegated = opts.delegated ? 1 : 0;
  if (delegated && (role !== 'member' || groups !== '[]')) throw new Error('delegated_invite');
  if (pending && inviteUsable(pending)) {
    // Quien invita por una capacidad no pisa la invitación de otra persona (la de un admin podría ser más amplia).
    if (delegated && (pending.invited_by !== invitedBy || !pending.delegated)) throw new Error('invite_pending');
    await db
      .prepare('UPDATE team_invites SET role = ?, apps = ?, group_ids = ?, locale = ?, invited_by = ?, expires_at = ?, any_email = ?, delegated = ? WHERE id = ?')
      .run(role, apps, groups, locale, invitedBy, expires, anyEmail, delegated, pending.id);
    return (await db.prepare('SELECT * FROM team_invites WHERE id = ?').get(pending.id)) as TeamInviteRow;
  }
  // Tampoco revoca la vencida de otra persona (se puede renovar al reenviarla).
  if (pending && delegated && (pending.invited_by !== invitedBy || !pending.delegated)) throw new Error('invite_pending');
  if (pending) await db.prepare("UPDATE team_invites SET status = 'revoked' WHERE id = ?").run(pending.id);
  const id = crypto.randomUUID();
  await db
    .prepare(
      `INSERT INTO team_invites (id, team_id, email, token, role, invited_by, expires_at, apps, group_ids, locale, any_email, delegated)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, teamId, clean, newToken(), role, invitedBy, expires, apps, groups, locale, anyEmail, delegated);
  return (await db.prepare('SELECT * FROM team_invites WHERE id = ?').get(id)) as TeamInviteRow;
}

export async function getInvite(inviteId: string, teamId: string): Promise<TeamInviteRow | null> {
  const row = (await getDb().prepare('SELECT * FROM team_invites WHERE id = ? AND team_id = ?').get(inviteId, teamId)) as
    | TeamInviteRow
    | undefined;
  return row ?? null;
}

/** Registra el resultado de mandar el email de la invitación. */
export async function markInviteSent(inviteId: string, result: { ok: boolean; error?: string; skipped?: boolean }): Promise<void> {
  await getDb()
    .prepare('UPDATE team_invites SET send_count = send_count + ?, last_sent_at = ?, email_status = ?, email_error = ? WHERE id = ?')
    .run(
      result.skipped ? 0 : 1,
      new Date().toISOString(),
      result.skipped ? 'skipped' : result.ok ? 'sent' : 'failed',
      result.ok ? '' : String(result.error ?? '').slice(0, 200),
      inviteId,
    );
}

/**
 * Manda (o reenvía) el email de una invitación ya creada y registra cómo
 * salió. La usan Ajustes › Miembros (vía lib/workspace-invites.ts) y otros
 * flujos que invitan gente (p. ej. el importador de HubSpot a los owners que
 * todavía no son miembros). `invitedBy`: id de quien invita o sus datos.
 */
export async function sendInviteEmail(
  invite: TeamInviteRow,
  opts: { url: string; locale?: string; invitedBy?: string | { id?: string; name?: string | null; email?: string | null } | null },
): Promise<{ status: 'sent' | 'failed' | 'skipped'; error?: string }> {
  const team = await getTeamById(invite.team_id);
  if (!team) return { status: 'failed', error: 'team_not_found' };
  const by = opts.invitedBy ?? invite.invited_by;
  const inviter =
    typeof by === 'string'
      ? ((await getDb().prepare('SELECT name, email FROM users WHERE id = ?').get(by)) as { name: string | null; email: string } | undefined)
      : by
        ? { name: by.name ?? null, email: by.email ?? '' }
        : undefined;
  const { sendInviteEmail: deliver } = await import('./invite-email');
  const res = await deliver({
    to: invite.email,
    url: opts.url,
    workspaceName: team.name,
    inviterName: inviter?.name?.trim() || inviter?.email?.split('@')[0] || team.name,
    inviterEmail: inviter?.email || null,
    role: normalizeInviteRole(invite.role),
    expiresAt: invite.expires_at,
    locale: opts.locale ?? invite.locale,
    logoUrl: team.logo_url ?? null,
    ...(() => {
      const d = describeApps(parseApps(invite.apps));
      return d.kind === 'list' ? { apps: d.names } : d.kind === 'except' ? { appsExcept: d.names } : {};
    })(),
  }).catch((err: unknown) => ({ status: 'failed' as const, error: err instanceof Error ? err.message : 'send_failed' }));
  await markInviteSent(invite.id, { ok: res.status === 'sent', skipped: res.status === 'skipped', error: res.error });
  return res;
}

export async function listPendingInvites(teamId: string): Promise<TeamInviteRow[]> {
  return (await getDb()
    .prepare("SELECT * FROM team_invites WHERE team_id = ? AND status = 'pending' ORDER BY created_at DESC")
    .all(teamId)) as TeamInviteRow[];
}

/** Invitaciones pendientes y vigentes para un email (en cualquier workspace). */
export async function listInvitesForEmail(
  email: string,
): Promise<Array<TeamInviteRow & { team_name: string; inviter_name: string | null; inviter_email: string | null }>> {
  const rows = (await getDb()
    .prepare(
      `SELECT i.*, t.name AS team_name, u.name AS inviter_name, u.email AS inviter_email FROM team_invites i
       JOIN teams t ON t.id = i.team_id LEFT JOIN users u ON u.id = i.invited_by
       WHERE i.email = ? AND i.status = 'pending'
       ORDER BY i.created_at DESC LIMIT 10`,
    )
    .all(email.trim().toLowerCase())) as Array<TeamInviteRow & { team_name: string; inviter_name: string | null; inviter_email: string | null }>;
  return rows.filter(inviteUsable);
}

export async function getInviteByToken(token: string): Promise<TeamInviteRow | null> {
  if (!token || token.length > 128) return null;
  const row = (await getDb().prepare('SELECT * FROM team_invites WHERE token = ?').get(token)) as TeamInviteRow | undefined;
  return row ?? null;
}

export function inviteUsable(invite: TeamInviteRow): boolean {
  if (invite.status !== 'pending') return false;
  if (invite.expires_at && new Date(invite.expires_at).getTime() < Date.now()) return false;
  return true;
}

export function inviteExpired(invite: TeamInviteRow): boolean {
  return invite.status === 'pending' && Boolean(invite.expires_at && new Date(invite.expires_at).getTime() < Date.now());
}

function inviteGroupIds(invite: TeamInviteRow): string[] {
  try {
    const parsed = JSON.parse(invite.group_ids ?? '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((g): g is string => typeof g === 'string') : [];
  } catch {
    return [];
  }
}

/** ¿Se puede aceptar con este email? Por defecto solo el invitado; admin siempre estricto. */
export function inviteAcceptsEmail(invite: TeamInviteRow, email: string): boolean {
  if (!invite.email || invite.email.toLowerCase() === email.trim().toLowerCase()) return true;
  return Number(invite.any_email ?? 0) === 1 && normalizeInviteRole(invite.role) !== 'admin';
}

/** Permite (o no) aceptar la invitación con otro email (al reenviarla). Nunca para admins. */
export async function setInviteAnyEmail(inviteId: string, teamId: string, any: boolean): Promise<void> {
  await getDb()
    .prepare("UPDATE team_invites SET any_email = ? WHERE id = ? AND team_id = ? AND role != 'admin'")
    .run(any ? 1 : 0, inviteId, teamId);
}

/**
 * Pedido de ingreso por dominio (cuando el workspace pide aprobación): queda
 * pendiente en Ajustes › Miembros hasta que un admin lo apruebe.
 */
export async function requestToJoin(team: TeamRow, userId: string, email: string, apps: AppAccess): Promise<TeamInviteRow> {
  const db = getDb();
  const existing = (await db
    .prepare("SELECT * FROM team_invites WHERE team_id = ? AND requested_by = ? AND kind = 'request' AND status = 'pending' LIMIT 1")
    .get(team.id, userId)) as TeamInviteRow | undefined;
  if (existing) return existing;
  const id = crypto.randomUUID();
  const expires = new Date(Date.now() + 30 * 86_400_000).toISOString();
  await db
    .prepare(
      `INSERT INTO team_invites (id, team_id, email, token, role, invited_by, expires_at, apps, kind, requested_by)
       VALUES (?, ?, ?, ?, 'member', '', ?, ?, 'request', ?)`,
    )
    .run(id, team.id, email.trim().toLowerCase(), newToken(), expires, serializeApps(apps), userId);
  // Aviso a owner y admins (solo con el pedido nuevo, no al repetirlo).
  const { notifyJoinRequest } = await import('./workspace-access-request');
  await notifyJoinRequest(team, { id: userId, email }).catch(() => undefined);
  return (await db.prepare('SELECT * FROM team_invites WHERE id = ?').get(id)) as TeamInviteRow;
}

/** Un admin aprueba un pedido de ingreso: la persona entra como member con las apps del pedido. */
export async function approveJoinRequest(inviteId: string, teamId: string, approverId: string): Promise<boolean> {
  const db = getDb();
  const req = (await db
    .prepare("SELECT * FROM team_invites WHERE id = ? AND team_id = ? AND kind = 'request' AND status = 'pending'")
    .get(inviteId, teamId)) as TeamInviteRow | undefined;
  if (!req?.requested_by) return false;
  const claim = await db
    .prepare("UPDATE team_invites SET status = 'accepted', accepted_by = ?, accepted_at = ? WHERE id = ? AND status = 'pending'")
    .run(req.requested_by, new Date().toISOString(), inviteId);
  if (claim.changes === 0) return false;
  await addMember(teamId, req.requested_by, 'member', { apps: parseApps(req.apps), invitedBy: approverId });
  return true;
}

/**
 * Acepta una invite: la marca usada (compare-and-set, así un link no sirve dos
 * veces aunque lleguen dos pedidos a la vez), suma a la persona con el rol,
 * las apps y los subequipos de la invitación y devuelve el equipo.
 */
export async function acceptInvite(invite: TeamInviteRow, userId: string): Promise<TeamRow | null> {
  if (!inviteUsable(invite) || invite.kind === 'request') return null;
  if (!(await (invite.delegated ? delegatedInviteStillValid(invite, userId) : inviterStillCan(invite)))) return null;
  const db = getDb();
  const now = new Date().toISOString();
  const claim = await db
    .prepare(
      `UPDATE team_invites SET status = 'accepted', accepted_by = ?, accepted_at = ?
       WHERE id = ? AND status = 'pending' AND (expires_at IS NULL OR expires_at > ?)`,
    )
    .run(userId, now, invite.id, now);
  if (claim.changes === 0) return null;
  const team = await getTeamById(invite.team_id);
  if (!team) return null;
  if (team.owner_id === userId) return team;
  const role = normalizeInviteRole(invite.role);
  await personalizeOwnWorkspace(userId);
  const apps = serializeApps(parseApps(invite.apps));
  const existing = await getMembership(team, userId);
  if (!existing) {
    await addMember(team.id, userId, role, { apps: parseApps(invite.apps), invitedBy: invite.invited_by });
  } else if (existing.role === 'guest' && role !== 'guest' && !invite.delegated) {
    // Un guest invitado como miembro pasa a miembro (una invitación nunca baja el rol).
    await db.prepare('UPDATE team_members SET role = ?, apps = ? WHERE team_id = ? AND user_id = ?').run(role, apps, team.id, userId);
    await promotedToMember(team.id, userId, role);
  } else if (existing.role === 'member' && role === 'admin') {
    // Como setMemberRole: un admin tiene todo por su rol, y lo guardado de member no vuelve si después baja.
    await db.prepare("UPDATE team_members SET role = 'admin', capabilities = '[]' WHERE team_id = ? AND user_id = ?").run(team.id, userId);
    await (await import('./permission-sets')).removePersonFromSets(team.id, userId);
  }
  const groupIds = role === 'guest' ? [] : inviteGroupIds(invite);
  if (groupIds.length) {
    const { addPersonToGroups } = await import('./workspace-groups');
    await addPersonToGroups(team.owner_id, userId, groupIds);
  }
  return team;
}

/** ¿Un admin la desactivó (está en workspace_removed_members)? Sin la tabla, no. */
export async function isDeactivated(teamId: string, userId: string): Promise<boolean> {
  try {
    return Boolean(await getDb().prepare('SELECT 1 AS x FROM workspace_removed_members WHERE team_id = ? AND user_id = ?').get(teamId, userId));
  } catch {
    return false;
  }
}

/**
 * Una invitación de un admin vale mientras quien la hizo pueda hacerla hoy, como
 * las delegadas: sigue en el workspace (con dos pasos si el workspace los pide),
 * sigue siendo admin (o pasó a owner) y todavía puede dar ese rol y esas apps.
 * Si lo sacaron o lo bajaron a member, sus invitaciones pendientes dejan de
 * servir; otro admin las puede reenviar (y pasan a ser suyas). Las del owner
 * valen siempre. Las muy viejas sin `invited_by` siguen como antes.
 */
async function inviterStillCan(invite: TeamInviteRow): Promise<boolean> {
  if (!invite.invited_by) return true;
  const team = await getTeamById(invite.team_id);
  if (!team) return false;
  if (team.owner_id === invite.invited_by) return true;
  const { memberActor } = await import('./member-permissions');
  const inviter = await memberActor(team, invite.invited_by);
  if (!inviter) return false;
  if (inviter.role === 'owner') return true;
  if (inviter.role !== 'admin') return false;
  const role = normalizeInviteRole(invite.role);
  if (role === 'admin') return false;
  if (role === 'guest') return true;
  const { canGrantApps } = await import('./workspace');
  const apps = parseApps(invite.apps);
  return canGrantApps(parseApps(inviter.apps), apps);
}

/**
 * Una invitación hecha por una capacidad (`<app>.invite`) vale mientras quien
 * la hizo pueda hacerla hoy: sigue en el workspace, tiene la capacidad y usa
 * esas apps (o ahora es admin y puede dar esas apps, u owner). Nunca sube a un
 * guest que ya estaba: eso lo decide un admin.
 */
async function delegatedInviteStillValid(invite: TeamInviteRow, userId: string): Promise<boolean> {
  const team = await getTeamById(invite.team_id);
  if (!team) return false;
  if (normalizeInviteRole(invite.role) !== 'member' || inviteGroupIds(invite).length) return false;
  const existing = await getMembership(team, userId);
  if (existing && existing.role === 'guest') return false;
  // A quien un admin desactivó lo vuelve a sumar un admin (reactivar), no una invitación delegada.
  if (await isDeactivated(team.id, userId)) return false;
  const { memberActor } = await import('./member-permissions');
  const inviter = await memberActor(team, invite.invited_by);
  if (!inviter) return false;
  if (inviter.role === 'owner') return true;
  const apps = parseApps(invite.apps);
  if (apps === '*' || !apps.length) return false;
  if (inviter.role === 'admin') {
    const { canGrantApps } = await import('./workspace');
    return canGrantApps(parseApps(inviter.apps), apps) && !apps.some((a) => inviter.blockedApps?.includes(a));
  }
  const { inviteAppsOf } = await import('./capabilities');
  const allowed = inviteAppsOf(inviter);
  return apps.every((a) => allowed.includes(a));
}

/**
 * La cuenta propia de quien entra por invitación arranca como "Personal" (uso
 * personal): no aparece como otro equipo con su nombre. Solo si es nueva y
 * no la configuró.
 */
async function personalizeOwnWorkspace(userId: string): Promise<void> {
  await getDb()
    .prepare(
      `UPDATE teams SET name = 'Personal', use_mode = 'personal' WHERE id = ? AND owner_id = ? AND keyed_by = 'owner' AND use_mode IS NULL
       AND EXISTS (SELECT 1 FROM users u WHERE u.id = ? AND u.onboarded_at IS NULL)`,
    )
    .run(`ws_${userId}`, userId, userId);
}

export async function revokeInvite(inviteId: string, teamId: string): Promise<boolean> {
  const res = await getDb()
    .prepare("UPDATE team_invites SET status = 'revoked' WHERE id = ? AND team_id = ? AND status = 'pending'")
    .run(inviteId, teamId);
  return res.changes > 0;
}

/** Renueva el vencimiento de una invitación pendiente (al reenviarla). */
export async function renewInvite(inviteId: string, teamId: string): Promise<void> {
  const expires = new Date(Date.now() + INVITE_TTL_DAYS * 86_400_000).toISOString();
  await getDb()
    .prepare("UPDATE team_invites SET expires_at = ? WHERE id = ? AND team_id = ? AND status = 'pending'")
    .run(expires, inviteId, teamId);
}

// ---------- Workspace activo ----------

/** Cambia el workspace activo. Un guest no puede entrar a un workspace ajeno. */
export async function setActiveTeam(userId: string, teamId: string | null): Promise<boolean> {
  if (teamId !== null) {
    const team = await getTeamById(teamId);
    if (!team) return false;
    const m = await getMembership(team, userId);
    if (!m || m.role === 'guest') return false;
  }
  await getDb().prepare('UPDATE users SET active_team_id = ? WHERE id = ?').run(teamId, userId);
  return true;
}

export interface ResolvedWorkspace {
  /** Dueño de los datos (el usuario mismo en su workspace). */
  owner: UserRow;
  /**
   * Equipo cuyo id usan Track y Chat como clave (solo equipos de antes de 128,
   * keyed_by = 'team'). null = las apps usan el id del owner.
   */
  team: TeamRow | null;
  /** Ficha del workspace activo: nombre, logo, modo, miembros. */
  workspace: TeamRow;
  role: TeamRole;
  apps: AppAccess;
  /** Capacidades que le dieron (lib/capabilities.ts); vacío para owner (las tiene todas por rol). */
  caps: Capability[];
}

/**
 * Resuelve el workspace efectivo del usuario. Si tiene active_team_id y sigue
 * siendo parte (no guest), devuelve el owner del equipo (los datos viven bajo
 * su id). Si el equipo ya no existe o lo sacaron, limpia la preferencia: el
 * acceso se corta en ese mismo request.
 */
export async function resolveWorkspace(
  user: UserRow,
  /**
   * La ficha propia ya pedida en paralelo con el usuario (lib/session.ts, con el id del JWT):
   * en el caso común (su workspace) ahorra una ida a la base en cada request. Si no llegó o es
   * de otro, se lee como siempre.
   */
  prefetchedOwn?: Promise<TeamRow | null> | null,
  opts: {
    /**
     * Espacio personal oculto (lib/personal-space.ts): si la persona es parte de otro workspace,
     * no se queda en su espacio personal sino que va a ese (y queda guardado, una sola escritura).
     * Solo la sesión del navegador: las API keys y el MCP resuelven su workspace por la credencial.
     */
    hidePersonal?: boolean;
  } = {},
): Promise<ResolvedWorkspace> {
  const own = async (): Promise<ResolvedWorkspace> => {
    const pre = prefetchedOwn ? await prefetchedOwn.catch(() => null) : null;
    const ficha = pre && pre.owner_id === user.id ? pre : await ensureWorkspace(user.id);
    if (opts.hidePersonal) {
      const moved = await leavePersonalSpace(user, ficha);
      if (moved) return moved;
    }
    return { owner: user, team: null, workspace: ficha, role: 'owner', apps: '*', caps: [] };
  };
  if (!user.active_team_id) return own();
  const team = await getTeamById(user.active_team_id);
  // La ficha propia elegida por id es el mismo espacio que null: pasa por own().
  if (team && team.owner_id === user.id && opts.hidePersonal && !teamKeyed(team)) return own();
  if (team && team.owner_id === user.id) {
    // Equipo propio: los de antes de 128 siguen con su clave; la ficha nueva es el workspace propio.
    return { owner: user, team: teamKeyed(team) ? team : null, workspace: team, role: 'owner', apps: '*', caps: [] };
  }
  const membership = team ? await getMembership(team, user.id) : null;
  if (!team || !membership || membership.role === 'guest') {
    await getDb()
      .prepare('UPDATE users SET active_team_id = NULL WHERE id = ? AND active_team_id = ?')
      .run(user.id, user.active_team_id)
      // Limpieza: con la base en solo lectura la página igual se arma con el workspace propio.
      .catch((err) => {
        if (!isWriteBlocked(err)) throw err;
      });
    return own();
  }
  const owner = (await getDb().prepare('SELECT * FROM users WHERE id = ?').get(team.owner_id)) as UserRow | undefined;
  // Workspace de una cuenta suspendida (lib/account-suspension.ts): nadie lo abre, cada uno queda en el suyo.
  if (!owner || owner.suspended_at) return own();
  return {
    owner,
    team: teamKeyed(team) ? team : null,
    workspace: team,
    role: normalizeRole(membership.role),
    apps: membership.apps,
    caps: membership.caps,
  };
}

/**
 * Quien se queda en su propio espacio (no es personal, o no es parte de otro workspace): se
 * recuerda un minuto por instancia, así su request no suma una lectura más cada vez.
 */
const STAY_OWN_MS = 60_000;
const stayOwn = new Map<string, number>();

/** Olvida lo recordado (de una persona, o todo). Sumarse a un workspace lo llama. */
export function forgetPersonalSpaceCache(userId?: string): void {
  if (userId) stayOwn.delete(userId);
  else stayOwn.clear();
}

/**
 * La sesión cayó en el espacio personal oculto: la pasa al workspace que la persona usó último
 * (si no, al primero) y lo guarda en active_team_id solo si cambió. null = se queda en el propio.
 */
async function leavePersonalSpace(user: UserRow, ficha: TeamRow): Promise<ResolvedWorkspace | null> {
  const now = Date.now();
  if ((stayOwn.get(user.id) ?? 0) > now) return null;
  const { personalSpaceTarget } = await import('./workspace');
  const target = await personalSpaceTarget(user.id, ficha).catch(() => null);
  if (!target) {
    // En e2e los specs suman gente directo en la base: sin recordar.
    if (stayOwn.size > 5000) stayOwn.clear();
    if (!isE2eTestEnv()) stayOwn.set(user.id, now + STAY_OWN_MS);
    return null;
  }
  // Se resuelve como cualquier workspace activo: la membresía se vuelve a mirar acá.
  const moved = await resolveWorkspace({ ...user, active_team_id: target });
  if (moved.workspace.id !== target) return null;
  if (user.active_team_id !== target) {
    await getDb()
      .prepare('UPDATE users SET active_team_id = ? WHERE id = ? AND active_team_id IS ?')
      .run(target, user.id, user.active_team_id ?? null)
      .catch((err) => {
        if (!isWriteBlocked(err)) throw err;
      });
    // La fila de esta request también: el layout, el switcher y la pantalla de permisos leen active_team_id.
    user.active_team_id = target;
  }
  return moved;
}
