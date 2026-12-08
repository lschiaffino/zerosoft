// SPDX-License-Identifier: LicenseRef-Zerosoft-EE
// Copyright (c) 2026 Zerosoft. Licensed under the Zerosoft Enterprise License (ee/LICENSE).

import { timingSafeEqual } from 'crypto';
import { getDb, getUserByEmail, getUserById, upsertUser, type TeamRow } from '@/lib/db';
import { addMember, getMemberRole, getTeamById, setMemberApps, setMemberRole } from '@/lib/teams';
import { emailDomain, joinSettings, updateWorkspace, workspaceModeOf } from '@/lib/workspace';
import { audit, getDeactivated } from '@/lib/workspace-admin';
import { connectionForEmail, getConnection, ssoDomains, type SamlConnection } from './config';
import { preflight, samlClient, SamlRejected, validateResponse, type SpUrls } from './protocol';
import { createTicket, dbCacheProvider, getRequest, newNonce, newRequestId, purgeExpired, redeemTicket, sha256, SAML_REQUEST_TTL_MS, type SamlSubject } from './store';

/**
 * El login SAML de punta a punta:
 *
 * 1. startLogin: con el email (dominio probado con SSO prendido) o el workspace, arma el
 *    AuthnRequest, lo guarda (saml_requests) atado al nonce de una cookie del navegador y
 *    devuelve la URL del IdP.
 * 2. finishLogin (ACS): la respuesta tiene que contestar un pedido nuestro de este workspace,
 *    empezado en este mismo navegador (contra login CSRF), y pasar validateResponse. Una
 *    respuesta no pedida (IdP-initiated, el tile de Okta) no se procesa: se vuelve a empezar un
 *    login SP-initiated para ese workspace, que el IdP contesta sin pedir nada porque ya hay sesión.
 * 3. El email tiene que ser de un dominio probado del workspace. Alta JIT como member (nunca admin)
 *    con las apps de "unirse por dominio"; un guest pasa a member, como con SCIM; alguien a quien
 *    desactivaron no vuelve solo. Cada login y cada bloqueo va a workspace_audit.
 * 4. Deja un ticket de un solo uso; /auth/sso/done lo canjea por la sesión de NextAuth.
 */

export function baseUrl(fallbackOrigin?: string): string {
  return (process.env.NEXTAUTH_URL || fallbackOrigin || 'http://localhost:3000').replace(/\/$/, '');
}

export function spUrls(teamId: string, base: string): SpUrls & { sloUrl: string; metadataUrl: string; loginUrl: string } {
  const id = encodeURIComponent(teamId);
  return {
    entityId: `${base}/api/sso/saml/metadata/${id}`,
    metadataUrl: `${base}/api/sso/saml/metadata/${id}`,
    acsUrl: `${base}/api/sso/saml/acs/${id}`,
    sloUrl: `${base}/api/sso/saml/slo/${id}`,
    loginUrl: `${base}/api/sso/saml/login?team=${id}`,
  };
}

const LOCALES = new Set(['en', 'es', 'pt']);
export function cleanLocale(v: unknown): string {
  return typeof v === 'string' && LOCALES.has(v) ? v : 'en';
}

export interface StartInput {
  teamId?: string | null;
  email?: string | null;
  returnTo?: string | null;
  locale: string;
  base: string;
}

/** URL del IdP y el nonce para la cookie del navegador. null si no hay SSO para ese email o workspace. */
export async function startLogin(input: StartInput): Promise<{ url: string; nonce: string; teamId: string } | null> {
  let team: TeamRow | null = null;
  let conn: SamlConnection | null = null;
  if (input.email) {
    const found = await connectionForEmail(input.email);
    if (found) ({ team, conn } = found);
  } else if (input.teamId) {
    team = await getTeamById(input.teamId);
    conn = team ? await getConnection(team.id) : null;
  }
  if (!team || !conn?.enabled) return null;
  if ((await ssoDomains(team)).length === 0) return null;
  await purgeExpired().catch(() => undefined);
  const nonce = newNonce();
  const requestId = newRequestId();
  const cache = dbCacheProvider(team.id, { browserHash: sha256(nonce), returnTo: input.returnTo ?? null, locale: input.locale });
  const url = await samlClient(conn, spUrls(team.id, input.base), cache, requestId).getAuthorizeUrlAsync('', undefined, {
    additionalParams: input.email ? { login_hint: input.email } : {},
  });
  return { url, nonce, teamId: team.id };
}

export type FinishResult =
  | { kind: 'ok'; ticket: string; returnTo: string | null; locale: string }
  | { kind: 'restart'; teamId: string }
  | { kind: 'rejected'; reason: string; code: 'sso_failed' | 'sso_domain' | 'sso_deactivated'; locale: string };

function sameHash(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** El POST del IdP al ACS de un workspace. */
export async function finishLogin(teamId: string, samlResponse: unknown, browserNonce: string | null, base: string): Promise<FinishResult> {
  const team = await getTeamById(teamId);
  const conn = team ? await getConnection(team.id) : null;
  if (!team || !conn?.enabled) return { kind: 'rejected', reason: 'sso_off', code: 'sso_failed', locale: 'en' };
  const sp = spUrls(team.id, base);
  let requestId: string | null;
  let malformed: string | null = null;
  try {
    requestId = preflight(samlResponse, sp).inResponseTo;
  } catch (err) {
    malformed = err instanceof SamlRejected ? err.reason : 'invalid_response';
    requestId = sniffInResponseTo(samlResponse);
  }
  // IdP-initiated: no se acepta (no se puede atar al navegador); se pide de nuevo desde acá.
  if (!requestId && !malformed) return { kind: 'restart', teamId: team.id };
  const pending = requestId ? await getRequest(requestId) : null;
  const locale = pending?.locale ?? 'en';
  // Lo que no contesta un pedido vigente de este workspace no se registra: cualquiera puede postear
  // al ACS y llenaría el registro. Lo demás (alguien empezó un login acá) sí.
  if (!pending || pending.kind !== 'login' || pending.teamId !== team.id || Date.now() - pending.createdAtMs > SAML_REQUEST_TTL_MS) {
    return reject(team, malformed ?? 'unknown_request', locale, { audit: false });
  }
  if (!browserNonce || !sameHash(sha256(browserNonce), pending.browserHash)) return reject(team, 'other_browser', locale);
  if (malformed) return reject(team, malformed, locale);
  let login;
  try {
    login = await validateResponse(conn, sp, dbCacheProvider(team.id), samlResponse);
  } catch (err) {
    return reject(team, err instanceof SamlRejected ? err.reason : 'invalid_response', locale);
  }
  const domains = await ssoDomains(team);
  if (!domains.includes(emailDomain(login.email))) {
    return reject(team, 'domain_not_allowed', locale, { label: login.email, code: 'sso_domain' });
  }
  const name = [login.givenName, login.familyName].filter(Boolean).join(' ') || null;
  const user = (await getUserByEmail(login.email)) ?? (await upsertUser({ email: login.email, name, image: null }));
  const joined = await ensureMember(team, user.id, login.email);
  if (joined === 'deactivated') return reject(team, 'deactivated', locale, { label: login.email, code: 'sso_deactivated', targetId: user.id });
  // Entra a este workspace.
  await getDb().prepare('UPDATE users SET active_team_id = ? WHERE id = ?').run(team.id, user.id);
  await audit({ teamId: team.id, actorId: user.id, targetId: user.id, targetLabel: login.email, action: 'saml.login', after: { via: 'saml', jit: joined === 'added' } });
  const ticket = await createTicket(team.id, user.id, { nameId: login.nameId || null, nameIdFormat: login.nameIdFormat, sessionIndex: login.sessionIndex });
  return { kind: 'ok', ticket, returnTo: pending.returnTo, locale };
}

/** InResponseTo de una respuesta que no pasó los chequeos, solo para saber si contesta un pedido nuestro. */
function sniffInResponseTo(b64: unknown): string | null {
  if (typeof b64 !== 'string' || b64.length > 400_000) return null;
  const xml = Buffer.from(b64.replace(/\s+/g, ''), 'base64').toString('utf8');
  return /<(?:[\w-]+:)?Response\b[^>]*?\sInResponseTo="([A-Za-z0-9_.-]{1,100})"/.exec(xml)?.[1] ?? null;
}

async function reject(
  team: TeamRow,
  reason: string,
  locale: string,
  extra: { label?: string; code?: 'sso_domain' | 'sso_deactivated'; targetId?: string; audit?: boolean } = {},
): Promise<FinishResult> {
  if (extra.audit === false) {
    console.warn('[saml] rejected', reason);
    return { kind: 'rejected', reason, code: 'sso_failed', locale };
  }
  await audit({
    teamId: team.id,
    actorId: extra.targetId ?? team.owner_id,
    targetId: extra.targetId ?? null,
    targetLabel: extra.label ?? '',
    action: 'saml.blocked',
    after: { via: 'saml', reason },
  });
  return { kind: 'rejected', reason, code: extra.code ?? 'sso_failed', locale };
}

/** Alta JIT (o nada si ya está). 'deactivated': la sacaron y SAML no la devuelve sola. */
async function ensureMember(team: TeamRow, userId: string, email: string): Promise<'present' | 'added' | 'deactivated'> {
  const role = await getMemberRole(team.id, userId);
  if (role && role !== 'guest') return 'present';
  const apps = joinSettings(team).apps;
  if (role === 'guest') {
    await setMemberRole(team.id, userId, 'member');
    await setMemberApps(team.id, userId, apps);
    await audit({ teamId: team.id, actorId: userId, targetId: userId, targetLabel: email, action: 'saml.add', after: { role: 'member', apps, from: 'guest', via: 'saml' } });
    return 'added';
  }
  if (await getDeactivated(team.id, userId)) return 'deactivated';
  await addMember(team.id, userId, 'member', { apps, invitedBy: team.owner_id });
  await audit({ teamId: team.id, actorId: userId, targetId: userId, targetLabel: email, action: 'saml.add', after: { role: 'member', apps, via: 'saml' } });
  if (workspaceModeOf(team) === 'personal') await updateWorkspace(team.id, { mode: 'team' });
  return 'added';
}

/** Canje del ticket desde lib/auth.ts (CredentialsProvider 'saml'). */
export async function redeemLoginTicket(raw: string): Promise<({ userId: string; email: string; teamId: string } & SamlSubject) | null> {
  const t = await redeemTicket(raw);
  if (!t) return null;
  const user = await getUserById(t.userId);
  // Sigue siendo parte del workspace (pudieron desactivarla entre el ACS y el canje).
  const role = user ? await getMemberRole(t.teamId, user.id) : null;
  if (!user || !role) return null;
  return { userId: user.id, email: user.email, teamId: t.teamId, nameId: t.nameId, nameIdFormat: t.nameIdFormat, sessionIndex: t.sessionIndex };
}

/**
 * ¿Este email tiene que entrar por SSO? Para el login con Google o código: personas (no el owner,
 * que guarda su acceso de emergencia) de un workspace que exige SSO en el dominio del email.
 */
export async function ssoRequiredForLogin(email: string): Promise<{ teamId: string; teamName: string } | null> {
  const found = await connectionForEmail(email);
  if (!found || !found.conn.enforce) return null;
  const user = await getUserByEmail(email);
  if (!user) return null;
  const role = await getMemberRole(found.team.id, user.id);
  if (!role || role === 'owner') return null;
  await audit({ teamId: found.team.id, actorId: user.id, targetId: user.id, targetLabel: user.email, action: 'saml.blocked', after: { via: 'saml', reason: 'sso_required' } });
  return { teamId: found.team.id, teamName: found.team.name };
}
