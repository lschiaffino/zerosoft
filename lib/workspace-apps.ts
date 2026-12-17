/**
 * Ajustes › Apps del workspace, en la base: una fila de workspace_apps por app
 * con regla (sin fila = para todos). La clave es el owner, como los datos y los
 * equipos del workspace. La regla en sí vive en lib/app-access.ts.
 */
import { getDb, type Db } from './db';
import { blockedApps, EMPTY_RULE, isDefaultRule, isRuleKey, parseRule, type WorkspaceAppRule, type WorkspaceAppRules } from './app-access';
import { isAdminEmail } from './feedback';
import { isE2eTestEnv } from './e2e-env';
import { isComingSoon, type ProductKey } from './products';
import { cleanFeaturedApps } from './featured-apps';
import type { TeamRole } from './teams';

function parseIds(raw: unknown): string[] {
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Apps en pausa de la plataforma: no se abren a un workspace salvo que tenga la fila en workspace_platform_apps (los que
 * ya las usaban, o los que habilita el staff desde Admin › Abuso). El staff las abre siempre, como las Próximamente.
 */
export const PLATFORM_GATED_APPS: readonly ProductKey[] = ['sign'];

type RuleRow = { app: string; mode: string; people: string; teams: string; denied?: string };

/**
 * Reglas del workspace del owner y las apps en pausa que tiene habilitadas, en una sola ida a la base (esto corre en
 * cada pedido). Sin las tablas (base vieja en un test) no hay reglas ni habilitaciones.
 */
export async function loadWorkspaceAppAccess(ownerId: string, db: Db = getDb()): Promise<{ rules: WorkspaceAppRules; grants: Set<string> }> {
  let rows: RuleRow[];
  try {
    rows = (await db
      .prepare(
        `SELECT app, mode, people, teams, denied FROM workspace_apps WHERE owner_id = ?
         UNION ALL SELECT app, 'platform_grant' AS mode, '[]' AS people, '[]' AS teams, '[]' AS denied FROM workspace_platform_apps WHERE owner_id = ?`,
      )
      .all(ownerId, ownerId)) as RuleRow[];
  } catch (err) {
    if (!/no such table/i.test(String(err))) throw err;
    // Solo una base sin las tablas (tests viejos) cuenta como "sin reglas"; cualquier otro error no abre nada.
    try {
      rows = (await db.prepare('SELECT app, mode, people, teams, denied FROM workspace_apps WHERE owner_id = ?').all(ownerId)) as RuleRow[];
    } catch (inner) {
      if (/no such table/i.test(String(inner))) return { rules: {}, grants: new Set() };
      throw inner;
    }
  }
  const rules: WorkspaceAppRules = {};
  const grants = new Set<string>();
  for (const r of rows) {
    if (r.mode === 'platform_grant') {
      grants.add(r.app);
      continue;
    }
    if (!isRuleKey(r.app)) continue;
    const rule = parseRule({ mode: r.mode, people: parseIds(r.people), teams: parseIds(r.teams), denied: parseIds(r.denied) });
    if (rule) rules[r.app] = rule;
  }
  return { rules, grants };
}

/** Reglas del workspace del owner. Sin la tabla (base vieja en un test) no hay reglas. */
export async function loadWorkspaceAppRules(ownerId: string, db: Db = getDb()): Promise<WorkspaceAppRules> {
  return (await loadWorkspaceAppAccess(ownerId, db)).rules;
}

/** Apps en pausa que este workspace no abre (vacío para el staff). */
export function platformGatedFor(grants: Set<string>, staff: boolean): ProductKey[] {
  return staff ? [] : PLATFORM_GATED_APPS.filter((app) => !grants.has(app));
}

/** El staff habilita (o vuelve a cerrar) una app en pausa para un workspace. */
export async function setPlatformApp(ownerId: string, app: ProductKey, on: boolean, staffId: string, db: Db = getDb()): Promise<boolean> {
  if (!PLATFORM_GATED_APPS.includes(app)) return false;
  const res = on
    ? await db.prepare('INSERT OR IGNORE INTO workspace_platform_apps (owner_id, app, granted_by, granted_at) VALUES (?, ?, ?, ?)').run(ownerId, app, staffId, new Date().toISOString())
    : await db.prepare('DELETE FROM workspace_platform_apps WHERE owner_id = ? AND app = ?').run(ownerId, app);
  return res.changes > 0;
}

/** Guarda la regla de una app ('all' borra la fila: es lo de siempre). Devuelve la anterior. */
export async function saveWorkspaceAppRule(
  ownerId: string,
  app: ProductKey,
  rule: WorkspaceAppRule,
  actorId: string,
  db: Db = getDb(),
): Promise<WorkspaceAppRule> {
  const before = (await loadWorkspaceAppRules(ownerId, db))[app] ?? EMPTY_RULE;
  if (isDefaultRule(rule)) {
    await db.prepare('DELETE FROM workspace_apps WHERE owner_id = ? AND app = ?').run(ownerId, app);
  } else {
    await db
      .prepare(
        `INSERT INTO workspace_apps (owner_id, app, mode, people, teams, denied, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
         ON CONFLICT(owner_id, app) DO UPDATE SET mode = excluded.mode, people = excluded.people, teams = excluded.teams, denied = excluded.denied,
           updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
      )
      .run(ownerId, app, rule.mode, JSON.stringify(rule.people), JSON.stringify(rule.teams), JSON.stringify(rule.denied), actorId);
  }
  return before;
}

/** Apps destacadas del workspace del owner, en el orden del menú. Sin la tabla (base vieja en un test), ninguna. */
export async function loadWorkspaceFeaturedApps(ownerId: string, db: Db = getDb()): Promise<ProductKey[]> {
  try {
    const rows = (await db.prepare('SELECT app FROM workspace_featured_apps WHERE owner_id = ?').all(ownerId)) as Array<{ app: string }>;
    return cleanFeaturedApps(rows.map((r) => r.app));
  } catch (err) {
    if (/no such table/i.test(String(err))) return [];
    throw err;
  }
}

/** Destaca una app o le saca la marca (una fila por app: dos admins a la vez no se pisan). Devuelve la lista nueva. */
export async function setWorkspaceFeaturedApp(ownerId: string, app: ProductKey, featured: boolean, actorId: string, db: Db = getDb()): Promise<ProductKey[]> {
  if (featured) {
    await db.prepare('INSERT INTO workspace_featured_apps (owner_id, app, created_by) VALUES (?, ?, ?) ON CONFLICT(owner_id, app) DO NOTHING').run(ownerId, app, actorId);
  } else {
    await db.prepare('DELETE FROM workspace_featured_apps WHERE owner_id = ? AND app = ?').run(ownerId, app);
  }
  return loadWorkspaceFeaturedApps(ownerId, db);
}

/** Equipos del workspace de una persona (sin la tabla, ninguno). */
async function personTeamIds(ownerId: string, personId: string, db: Db): Promise<string[]> {
  try {
    const rows = (await db
      .prepare(
        `SELECT m.group_id FROM workspace_group_members m JOIN workspace_groups g ON g.id = m.group_id
         WHERE g.workspace_id = ? AND m.user_id = ?`,
      )
      .all(ownerId, personId)) as Array<{ group_id: string }>;
    return rows.map((r) => r.group_id);
  } catch {
    return [];
  }
}

/** ¿Es staff de zerosoft? (ADMIN_EMAILS: abre las apps "Próximamente" para probarlas.) */
export function isStaff(email: string | null | undefined): boolean {
  return isAdminEmail(email) || e2eOpensComingSoon(email);
}

/** Dominio de las personas de prueba que NO abren las apps "Próximamente" (e2e del corte). */
export const E2E_NOT_STAFF_DOMAIN = '@soon-e2e.io';

/**
 * Solo en los e2e: con E2E_COMING_SOON_OPEN=1 todas las cuentas de prueba abren
 * las apps "Próximamente" (para que las suites de esas apps sigan probándolas),
 * menos las de @soon-e2e.io, que prueban el corte. Falla cerrado, como la
 * identidad de prueba de lib/session.ts: además de la variable, solo en CI,
 * tests o el next dev de E2E_DEV=1 (lib/e2e-env.ts) y nunca en Vercel, así que
 * en producción no hace nada.
 */
function e2eOpensComingSoon(email: string | null | undefined): boolean {
  if (process.env.E2E_COMING_SOON_OPEN !== '1') return false;
  if (!isE2eTestEnv()) return false;
  return !(email ?? '').toLowerCase().endsWith(E2E_NOT_STAFF_DOMAIN);
}

/**
 * Apps que la persona no abre en el workspace del owner por la plataforma
 * (Próximamente) o por Apps del workspace. Sus toggles de Miembros van aparte
 * (canUseApp). Una sola lectura de la base; dos si hay una regla "algunos".
 */
export async function blockedAppsFor(
  subject: { ownerId: string; personId: string; role: string | null | undefined; email: string | null | undefined; staff?: boolean },
  db: Db = getDb(),
): Promise<ProductKey[]> {
  const { rules, grants } = await loadWorkspaceAppAccess(subject.ownerId, db);
  const needsTeams = Object.values(rules).some((r) => r?.mode === 'some') && subject.role !== 'owner' && subject.role !== 'admin';
  const teamIds = needsTeams ? await personTeamIds(subject.ownerId, subject.personId, db) : [];
  const staff = subject.staff ?? isStaff(subject.email);
  const blocked = blockedApps({ role: subject.role, personId: subject.personId, teamIds, staff }, rules);
  // Apps en pausa (Sign): solo los workspaces habilitados.
  for (const app of platformGatedFor(grants, staff)) if (!blocked.includes(app)) blocked.push(app);
  return blocked;
}

/**
 * ¿La persona puede usar la app en el workspace, fuera de un pedido (avisos y
 * emails del cron)? Las tres capas, como la sesión: sigue en el workspace,
 * sus apps de Miembros y Apps del workspace (blockedAppsFor).
 *
 * `beforeLaunch`: para los avisos de una app que todavía está en Próximamente
 * (Hiring, Social) se miran igual el workspace, Miembros y Apps del workspace,
 * pero no el corte de plataforma (ese lo cuida la sesión): así el día que la
 * app sale ya están bien.
 */
export async function personCanUseApp(
  ownerId: string,
  personId: string,
  app: ProductKey,
  db: Db = getDb(),
  opts: { beforeLaunch?: boolean } = {},
): Promise<{ role: TeamRole } | null> {
  const { personAppAccess } = await import('./api-auth');
  const access = await personAppAccess(ownerId, personId).catch(() => null);
  if (!access) return null;
  const { canUseApp } = await import('./workspace');
  if (!canUseApp({ role: access.role, apps: access.apps as never }, app)) return null;
  const email = opts.beforeLaunch ? undefined : ((await db.prepare('SELECT email FROM users WHERE id = ?').get(personId)) as { email: string | null } | undefined);
  const blocked = await blockedAppsFor({ ownerId, personId, role: access.role, email: email?.email ?? null, ...(opts.beforeLaunch ? { staff: true } : {}) }, db);
  return blocked.includes(app) ? null : { role: access.role };
}

/** Solo plataforma (sin base): para quien no tiene workspace resuelto todavía. */
export function comingSoonBlocked(email: string | null | undefined): ProductKey[] {
  return isStaff(email) ? [] : blockedApps({ role: 'owner', personId: '', staff: false }).filter((a) => isComingSoon(a));
}
