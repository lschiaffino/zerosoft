/**
 * Invitar gente al workspace por email: crear (o reusar) la invitación,
 * mandar el email (lib/invite-email.ts) y registrar cómo salió. Si el email
 * no sale, la invitación igual queda y la UI ofrece copiar el link.
 */
import { getDb, type TeamInviteRow, type TeamRow } from './db';
import { rateLimit } from './rate-limit';
import {
  createInvite,
  getInvite,
  markInviteSent,
  normalizeInviteRole,
  renewInvite,
  sendInviteEmail,
  type InviteRole,
} from './teams';
import { getMembership, parseApps, updateWorkspace, workspaceModeOf, type AppAccess } from './workspace';

export const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
export const MAX_INVITES_PER_REQUEST = 50;

/** Separa una lista pegada ("a@x.com, b@y.com\nc@z.com", "Ana <ana@x.com>") en emails únicos, en minúsculas. */
export function parseEmailList(raw: unknown): { valid: string[]; invalid: string[] } {
  // "Ana Pérez <ana@x.com>" → "ana@x.com" antes de partir por comas y espacios.
  const text = (Array.isArray(raw) ? raw.map(String).join(',') : String(raw ?? '')).replace(/[^,;\n<>]*<([^<>]+)>/g, ',$1,');
  const parts = text
    .split(/[\s,;]+/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => (/<([^>]+)>/.exec(p)?.[1] ?? p).replace(/^mailto:/i, '').trim().toLowerCase());
  const valid: string[] = [];
  const invalid: string[] = [];
  for (const p of parts) {
    if (EMAIL_RE.test(p) && p.length <= 254) {
      if (!valid.includes(p)) valid.push(p);
    } else if (!/^<|>$/.test(p) && !invalid.includes(p)) invalid.push(p);
  }
  return { valid, invalid };
}

export function inviteUrl(base: string, token: string, locale: string): string {
  const l = locale === 'es' || locale === 'pt' ? locale : 'en';
  return `${base.replace(/\/$/, '')}/${l}/invite/${token}`;
}

export type InviteOutcome = {
  email: string;
  status: 'sent' | 'failed' | 'skipped' | 'member' | 'invalid' | 'limited' | 'pending';
  inviteId?: string;
  url?: string;
  error?: string;
};

export interface Inviter {
  id: string;
  name: string | null;
  email: string;
}

async function validGroupIds(ownerId: string, ids: unknown): Promise<string[]> {
  if (!Array.isArray(ids)) return [];
  const out: string[] = [];
  for (const id of [...new Set(ids.filter((x): x is string => typeof x === 'string'))].slice(0, 50)) {
    const ok = await getDb().prepare('SELECT 1 AS x FROM workspace_groups WHERE id = ? AND workspace_id = ?').get(id, ownerId);
    if (ok) out.push(id);
  }
  return out;
}

/** Manda (o vuelve a mandar) el email de una invitación y lo registra (teams.sendInviteEmail). */
async function deliver(_team: TeamRow, invite: TeamInviteRow, inviter: Inviter, base: string): Promise<InviteOutcome> {
  const url = inviteUrl(base, invite.token, invite.locale ?? 'en');
  const res = await sendInviteEmail(invite, { url, locale: invite.locale, invitedBy: inviter });
  return { email: invite.email, status: res.status, inviteId: invite.id, url, ...(res.error ? { error: res.error } : {}) };
}

/**
 * Invita a varias personas. Quien ya es parte queda como 'member' (no se le
 * manda nada); cada una de las demás recibe su link de un solo uso.
 */
export async function inviteMany(opts: {
  team: TeamRow;
  inviter: Inviter;
  emails: unknown;
  role?: unknown;
  apps?: unknown;
  groupIds?: unknown;
  locale?: string;
  base: string;
  /**
   * Invita un member por una capacidad (`<app>.invite`): no sube guests que ya
   * están ni toca la invitación pendiente de otra persona ('pending', sin link).
   */
  delegated?: boolean;
}): Promise<{ results: InviteOutcome[]; invalid: string[] }> {
  const { valid, invalid } = parseEmailList(opts.emails);
  const role: InviteRole = normalizeInviteRole(opts.role);
  const asked: AppAccess = role === 'guest' ? [] : parseApps(Array.isArray(opts.apps) ? opts.apps : opts.apps ?? '*');
  // Nadie invita con apps que no tiene, venga de donde venga el pedido (Miembros, el asistente, importar del CRM):
  // fuera del owner, las apps pedidas se recortan a las de quien invita.
  const inviterAccess = await getMembership(opts.team, opts.inviter.id);
  const mine: AppAccess = inviterAccess ? inviterAccess.apps : [];
  const apps: AppAccess = mine === '*' ? asked : asked === '*' ? mine : asked.filter((a) => mine.includes(a));
  const groupIds = role === 'guest' || opts.delegated ? [] : await validGroupIds(opts.team.owner_id, opts.groupIds);
  const results: InviteOutcome[] = [];
  // Invitar a alguien pasa el workspace a modo equipo.
  if (valid.length && workspaceModeOf(opts.team) === 'personal') await updateWorkspace(opts.team.id, { mode: 'team' });
  // Cuentas nuevas (menos de 7 días): como mucho 20 invitaciones por día, para frenar el envío masivo.
  const inviterRow = (await getDb().prepare('SELECT created_at FROM users WHERE id = ?').get(opts.inviter.id)) as { created_at?: string } | undefined;
  const createdMs = inviterRow?.created_at ? Date.parse(inviterRow.created_at.replace(' ', 'T') + (inviterRow.created_at.includes('Z') ? '' : 'Z')) : 0;
  const newAccount = Number.isFinite(createdMs) && Date.now() - createdMs < 7 * 86_400_000;
  for (const email of valid.slice(0, MAX_INVITES_PER_REQUEST)) {
    const existing = (await getDb().prepare('SELECT id FROM users WHERE lower(email) = ?').get(email)) as { id: string } | undefined;
    if (existing) {
      const m = await getMembership(opts.team, existing.id);
      // Un guest que ya está, para quien invita por una capacidad: lo mismo que otra invitación pendiente
      // ('pending', sin decir cuál de las dos), así no ve quién es guest.
      const { isDeactivated } = await import('./teams');
      if (opts.delegated && ((m && m.role === 'guest' && role !== 'guest') || (!m && (await isDeactivated(opts.team.id, existing.id))))) {
        results.push({ email, status: 'pending' });
        continue;
      }
      if (m && (m.role !== 'guest' || role === 'guest')) {
        results.push({ email, status: 'member' });
        continue;
      }
    }
    const limit = newAccount
      ? await rateLimit(`invite:new-account:${opts.inviter.id}`, 20, 86_400)
      : await rateLimit(`invite:send:${opts.team.id}`, 200, 86_400);
    if (!limit.ok) {
      results.push({ email, status: 'limited' });
      continue;
    }
    let invite: TeamInviteRow;
    try {
      invite = await createInvite(opts.team.id, email, opts.inviter.id, { role, apps, groupIds, locale: opts.locale, delegated: opts.delegated });
    } catch (err) {
      if (opts.delegated && /invite_pending/.test(String(err))) {
        results.push({ email, status: 'pending' });
        continue;
      }
      throw err;
    }
    results.push(await deliver(opts.team, invite, opts.inviter, opts.base));
  }
  return { results, invalid: [...invalid, ...valid.slice(MAX_INVITES_PER_REQUEST)] };
}

/**
 * Reenvía una invitación pendiente: renueva el vencimiento y vuelve a mandar
 * el email. Como mucho una vez por minuto y cinco por día por invitación.
 */
export async function resendInvite(opts: {
  team: TeamRow;
  inviteId: string;
  inviter: Inviter;
  base: string;
  /** La reenvía un member por su capacidad (sigue siendo delegada). */
  delegated?: boolean;
}): Promise<InviteOutcome | { error: 'not_found' | 'rate_limited' }> {
  const invite = await getInvite(opts.inviteId, opts.team.id);
  if (!invite || invite.status !== 'pending') return { error: 'not_found' };
  const minute = await rateLimit(`invite:resend:${invite.id}`, 1, 60);
  const day = minute.ok ? await rateLimit(`invite:resend-day:${invite.id}`, 5, 86_400) : minute;
  if (!minute.ok || !day.ok) return { error: 'rate_limited' };
  // Reenviar renueva el plazo (también si ya había vencido). Quien la reenvía se hace cargo: la invitación
  // pasa a ser suya (y al aceptarla se mira lo que puede él), así no muere si quien la hizo ya no está. Si era
  // de otra persona, vuelve a aceptarse solo con el email invitado (abrirla a otro email lo decide quien la hizo).
  // Un member reenvía solo si sigue siendo suya y delegada (si un admin la tomó en el medio, no se la saca).
  if (opts.delegated) {
    const own = await getDb()
      .prepare("UPDATE team_invites SET invited_by = ?, delegated = 1 WHERE id = ? AND team_id = ? AND status = 'pending' AND invited_by = ? AND delegated = 1")
      .run(opts.inviter.id, invite.id, opts.team.id, opts.inviter.id);
    if (own.changes === 0) return { error: 'not_found' };
    await renewInvite(invite.id, opts.team.id);
  } else {
    await renewInvite(invite.id, opts.team.id);
    await getDb()
      .prepare(
        "UPDATE team_invites SET invited_by = ?, delegated = 0, any_email = CASE WHEN invited_by = ? THEN any_email ELSE 0 END WHERE id = ? AND team_id = ? AND status = 'pending'",
      )
      .run(opts.inviter.id, opts.inviter.id, invite.id, opts.team.id);
  }
  const fresh = (await getInvite(invite.id, opts.team.id))!;
  return deliver(opts.team, fresh, opts.inviter, opts.base);
}
