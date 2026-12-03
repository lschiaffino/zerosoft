/**
 * Una persona del workspace como la ve la regla de permisos fuera de su propio
 * pedido (al aceptar una invitación que hizo, en un aviso): rol, apps,
 * capacidades y apps cortadas, con los mismos cortes que su sesión
 * (lib/session.ts): sigue en el workspace, tiene dos pasos si el workspace los
 * exige y Apps del workspace.
 */
import { getDb, type Db, type TeamRow, type UserRow } from './db';
import type { CapabilityActor } from './capabilities';
import { mfaEnabled } from './account-security';
import { getMembership, type WorkspaceRole } from './workspace';
import { blockedAppsFor } from './workspace-apps';

export interface MemberActor extends CapabilityActor {
  role: WorkspaceRole;
}

/** null si la persona ya no es parte o hoy no podría entrar al workspace. */
export async function memberActor(team: Pick<TeamRow, 'id' | 'owner_id' | 'require_mfa'>, personId: string, db: Db = getDb()): Promise<MemberActor | null> {
  if (!personId) return null;
  const m = await getMembership(team, personId, db);
  if (!m) return null;
  if (m.role === 'owner') return { role: 'owner', apps: '*', caps: [], blockedApps: [] };
  const user = (await db.prepare('SELECT email, mfa_enabled_at FROM users WHERE id = ?').get(personId)) as Pick<UserRow, 'email' | 'mfa_enabled_at'> | undefined;
  if (!user) return null;
  if (team.require_mfa && !mfaEnabled(user)) return null;
  if (m.role === 'guest') return { role: 'guest', apps: [], caps: [], blockedApps: [] };
  const blockedApps = await blockedAppsFor({ ownerId: team.owner_id, personId, role: m.role, email: user.email }, db);
  return { role: m.role, apps: m.apps, caps: m.caps, blockedApps };
}
