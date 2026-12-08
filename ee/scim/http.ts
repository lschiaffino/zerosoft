// SPDX-License-Identifier: LicenseRef-Zerosoft-EE
// Copyright (c) 2026 Zerosoft. Licensed under the Zerosoft Enterprise License (ee/LICENSE).

import type { TeamRow } from '@/lib/db';
import { clientIp, rateLimit } from '@/lib/rate-limit';
import { cleanLine } from '@/lib/workspace';
import { audit } from '@/lib/workspace-admin';
import { errorBody, listResponse, ScimError, SCIM_USER_SCHEMA, serviceProviderConfig, userResourceType, userSchema } from './protocol';
import { authenticateScimToken, countActiveTokens, createScimToken, hashToken, listScimTokens, MAX_ACTIVE_TOKENS, revokeScimToken, type ScimAuth } from './tokens';
import { createUser, deleteUser, getUser, listUsers, patchUser, replaceUser } from './users';
import { groupResourceType, groupSchema, SCIM_GROUP_SCHEMA } from './group-protocol';
import { createGroup, deleteGroup, getGroup, listGroups, patchGroup, replaceGroup } from './groups';

/** Pedidos por minuto de un token: sobra para una sincronización completa de Okta o Entra. */
export const SCIM_RATE_PER_MINUTE = 300;

const SCIM_TYPE = 'application/scim+json';

function scimJson(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': SCIM_TYPE, 'cache-control': 'no-store', ...headers } });
}

function scimError(status: number, detail: string, scimType?: string, headers: Record<string, string> = {}): Response {
  return scimJson(errorBody(status, detail, scimType), status, headers);
}

function bearer(req: Request): string | null {
  const m = /^bearer\s+(.+)$/i.exec(req.headers.get('authorization')?.trim() ?? '');
  return m ? m[1].trim() || null : null;
}

function baseUrl(req: Request): string {
  return `${(process.env.NEXTAUTH_URL || new URL(req.url).origin).replace(/\/$/, '')}/api/scim/v2`;
}

async function readJson(req: Request): Promise<unknown> {
  const text = await req.text();
  if (text.length > 100_000) throw new ScimError(413, 'The request body is too large.');
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new ScimError(400, 'The request body is not valid JSON.', 'invalidSyntax');
  }
}

async function authenticate(req: Request): Promise<ScimAuth | Response> {
  const raw = bearer(req);
  const challenge = { 'www-authenticate': 'Bearer realm="zerosoft SCIM"' };
  if (!raw) return scimError(401, 'Missing bearer token. Create one in Settings, Workspace, SCIM.', undefined, challenge);
  // Se limita antes de validar: tampoco sirve para probar tokens a fuerza bruta.
  const limited = await rateLimit(`scim:${hashToken(raw)}`, SCIM_RATE_PER_MINUTE, 60);
  if (!limited.ok) {
    return scimError(429, `Rate limit exceeded: ${SCIM_RATE_PER_MINUTE} requests per minute.`, undefined, {
      'retry-after': String(Math.max(1, Math.ceil((limited.resetAt - Date.now()) / 1000))),
    });
  }
  const auth = await authenticateScimToken(raw);
  if (!auth) {
    const byIp = await rateLimit(`scim-invalid:${clientIp(req)}`, 20, 60);
    if (!byIp.ok) return scimError(429, 'Too many invalid tokens.');
    return scimError(401, 'Invalid or revoked SCIM token.', undefined, challenge);
  }
  return auth;
}

/** `/api/scim/v2/<segments>`: Users, Groups (teams de Track), ServiceProviderConfig, ResourceTypes y Schemas. */
export async function handleScimRequest(req: Request, segments: string[]): Promise<Response> {
  const auth = await authenticate(req);
  if (auth instanceof Response) return auth;
  const base = baseUrl(req);
  const method = req.method.toUpperCase();
  const [resource, id, extra] = segments;
  const notAllowed = () => scimError(405, `${method} is not supported here.`);
  try {
    if (extra !== undefined) return scimError(404, 'Not found.');
    switch (resource) {
      case 'ServiceProviderConfig':
        if (id !== undefined) return scimError(404, 'Not found.');
        return method === 'GET' ? scimJson(serviceProviderConfig(base)) : notAllowed();
      case 'ResourceTypes': {
        if (method !== 'GET') return notAllowed();
        if (id === undefined) return scimJson(listResponse([userResourceType(base), groupResourceType(base)], 1, 100));
        if (id === 'User') return scimJson(userResourceType(base));
        return id === 'Group' ? scimJson(groupResourceType(base)) : scimError(404, `Resource type ${id} not found.`);
      }
      case 'Schemas': {
        if (method !== 'GET') return notAllowed();
        if (id === undefined) return scimJson(listResponse([userSchema(base), groupSchema(base)], 1, 100));
        if (id === SCIM_USER_SCHEMA) return scimJson(userSchema(base));
        return id === SCIM_GROUP_SCHEMA ? scimJson(groupSchema(base)) : scimError(404, `Schema ${id} not found.`);
      }
      case 'Users': {
        if (id === undefined) {
          if (method === 'GET') return scimJson(await listUsers(auth, new URL(req.url).searchParams, base));
          if (method === 'POST') {
            const created = await createUser(auth, await readJson(req), base);
            return scimJson(created, 201, { location: created.meta.location });
          }
          return notAllowed();
        }
        if (method === 'GET') return scimJson(await getUser(auth, id, base));
        if (method === 'PUT') return scimJson(await replaceUser(auth, id, await readJson(req), base));
        if (method === 'PATCH') return scimJson(await patchUser(auth, id, await readJson(req), base));
        if (method === 'DELETE') {
          await deleteUser(auth, id);
          return new Response(null, { status: 204 });
        }
        return notAllowed();
      }
      case 'Groups': {
        const params = new URL(req.url).searchParams;
        if (id === undefined) {
          if (method === 'GET') return scimJson(await listGroups(auth, params, base));
          if (method === 'POST') {
            const created = await createGroup(auth, await readJson(req), base);
            return scimJson(created, 201, { location: created.meta.location });
          }
          return notAllowed();
        }
        if (method === 'GET') return scimJson(await getGroup(auth, id, params, base));
        if (method === 'PUT') return scimJson(await replaceGroup(auth, id, await readJson(req), base));
        if (method === 'PATCH') return scimJson(await patchGroup(auth, id, await readJson(req), base));
        if (method === 'DELETE') {
          await deleteGroup(auth, id);
          return new Response(null, { status: 204 });
        }
        return notAllowed();
      }
      default:
        return scimError(404, 'Not found.');
    }
  } catch (err) {
    if (err instanceof ScimError) return scimError(err.status, err.detail, err.scimType);
    console.error('[scim]', err);
    return scimError(500, 'Something went wrong. Try again.');
  }
}

// ---------- Tokens (Ajustes › Workspace › SCIM) ----------

export interface ScimTokensCtx {
  team: TeamRow;
  /** Persona real que pide (owner o admin; la ruta del core ya lo chequeó). */
  actorId: string;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

export async function handleScimTokens(req: Request, ctx: ScimTokensCtx): Promise<Response> {
  const method = req.method.toUpperCase();
  if (method === 'GET') return json({ tokens: await listScimTokens(ctx.team.id) });
  if (method === 'POST') {
    const body = (await req.json().catch(() => null)) as { name?: unknown } | null;
    const name = cleanLine(typeof body?.name === 'string' ? body.name : '', 80);
    if (!name) return json({ error: 'invalid_name' }, 400);
    if ((await countActiveTokens(ctx.team.id)) >= MAX_ACTIVE_TOKENS) return json({ error: 'too_many' }, 409);
    const limit = await rateLimit(`scim-token:${ctx.team.id}`, 20, 3600);
    if (!limit.ok) return json({ error: 'rate_limited' }, 429);
    const { token, dto } = await createScimToken(ctx.team.id, ctx.actorId, name);
    await audit({ teamId: ctx.team.id, actorId: ctx.actorId, targetLabel: name, action: 'scim.token.create', after: { id: dto.id, prefix: dto.prefix } });
    return json({ token, ...dto }, 201);
  }
  if (method === 'DELETE') {
    const id = new URL(req.url).searchParams.get('id') ?? '';
    const name = id ? await revokeScimToken(ctx.team.id, id, ctx.actorId) : null;
    if (name === null) return json({ error: 'not_found' }, 404);
    await audit({ teamId: ctx.team.id, actorId: ctx.actorId, targetLabel: name, action: 'scim.token.revoke', after: { id } });
    return new Response(null, { status: 204 });
  }
  return json({ error: 'method_not_allowed' }, 405);
}
