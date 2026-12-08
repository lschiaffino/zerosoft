// SPDX-License-Identifier: LicenseRef-Zerosoft-EE
// Copyright (c) 2026 Zerosoft. Licensed under the Zerosoft Enterprise License (ee/LICENSE).

/**
 * SCIM 2.0 (RFC 7643 y 7644): formas de los recursos, filtros y PATCH, sin
 * base de datos. Cubre lo que mandan Okta y Microsoft Entra:
 * - filtro `userName eq "…"` (también externalId, id, emails.value, active);
 * - PATCH con o sin `path`, `op` en cualquier caja ("Replace" de Entra) y
 *   booleanos como texto ("False" de Entra sin aadOptscim062020);
 * - paths con filtro de valor: `emails[type eq "work"].value`.
 */

export const SCIM_USER_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:User';
export const SCIM_ENTERPRISE_SCHEMA = 'urn:ietf:params:scim:schemas:extension:enterprise:2.0:User';
export const SCIM_LIST_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:ListResponse';
export const SCIM_ERROR_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:Error';
export const SCIM_PATCH_SCHEMA = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
export const SCIM_SPC_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig';
export const SCIM_RT_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:ResourceType';
export const SCIM_SCHEMA_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:Schema';

export const MAX_PAGE = 100;

/** Lo que el IdP dice de una persona. `email` null = el IdP no mandó emails (vale userName). */
export interface ScimState {
  userName: string;
  email: string | null;
  externalId: string | null;
  givenName: string | null;
  familyName: string | null;
  displayName: string | null;
  active: boolean;
}

export class ScimError extends Error {
  constructor(
    public status: number,
    public detail: string,
    public scimType?: string,
  ) {
    super(detail);
  }
}

export function errorBody(status: number, detail: string, scimType?: string) {
  return { schemas: [SCIM_ERROR_SCHEMA], status: String(status), ...(scimType ? { scimType } : {}), detail };
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function looksLikeEmail(v: string | null | undefined): v is string {
  return typeof v === 'string' && v.length <= 254 && EMAIL_RE.test(v.trim());
}

/** El email de la cuenta: el que mandó el IdP en `emails`, o userName si es un email. */
export function accountEmailOf(s: Pick<ScimState, 'userName' | 'email'>): string | null {
  if (looksLikeEmail(s.email)) return s.email.trim().toLowerCase();
  if (looksLikeEmail(s.userName)) return s.userName.trim().toLowerCase();
  return null;
}

function str(v: unknown, max = 200): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
}

/** true/false, también "True"/"False" (Entra) y 1/0. */
export function toBool(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase();
    if (s === 'true' || s === '1') return true;
    if (s === 'false' || s === '0') return false;
  }
  return null;
}

/** El email que importa de una lista `emails`: el primario, si no el de trabajo, si no el primero. */
export function pickEmail(raw: unknown): string | null {
  if (!Array.isArray(raw)) return null;
  const list = raw.filter((e): e is Record<string, unknown> => Boolean(e) && typeof e === 'object');
  const chosen =
    list.find((e) => toBool(e.primary) === true) ?? list.find((e) => String(e.type ?? '').toLowerCase() === 'work') ?? list[0];
  return chosen ? str(chosen.value, 254) : null;
}

/** Estado a partir de un recurso User completo (POST y PUT). */
export function stateFromResource(body: unknown, current?: ScimState): ScimState {
  if (!body || typeof body !== 'object') throw new ScimError(400, 'The body must be a SCIM User.', 'invalidSyntax');
  const b = body as Record<string, unknown>;
  const name = (b.name && typeof b.name === 'object' ? b.name : {}) as Record<string, unknown>;
  const userName = str(b.userName, 254);
  if (!userName) throw new ScimError(400, 'userName is required.', 'invalidValue');
  const active = b.active === undefined ? (current?.active ?? true) : toBool(b.active);
  if (active === null) throw new ScimError(400, 'active must be a boolean.', 'invalidValue');
  return {
    userName,
    email: pickEmail(b.emails),
    externalId: str(b.externalId),
    givenName: str(name.givenName),
    familyName: str(name.familyName),
    displayName: str(b.displayName) ?? str(name.formatted),
    active,
  };
}

const URN_PREFIXES = [`${SCIM_USER_SCHEMA}:`, `${SCIM_ENTERPRISE_SCHEMA}:`];

function stripUrn(path: string): string {
  for (const p of URN_PREFIXES) if (path.toLowerCase().startsWith(p.toLowerCase())) return path.slice(p.length);
  return path;
}

/** Aplica un atributo (path ya normalizado) al estado. Paths que no usamos se ignoran, como pide RFC 7644 para lo que no se guarda. */
function setAttr(next: ScimState, rawPath: string, value: unknown, op: 'add' | 'replace' | 'remove'): void {
  const path = stripUrn(rawPath.trim());
  const p = path.toLowerCase();
  const remove = op === 'remove';
  switch (p) {
    case 'active': {
      if (remove) return;
      const b = toBool(value);
      if (b === null) throw new ScimError(400, 'active must be a boolean.', 'invalidValue');
      next.active = b;
      return;
    }
    case 'username': {
      const v = remove ? null : str(value, 254);
      if (!v) throw new ScimError(400, 'userName is required.', 'mutability');
      next.userName = v;
      return;
    }
    case 'externalid':
      next.externalId = remove ? null : str(value);
      return;
    case 'displayname':
      next.displayName = remove ? null : str(value);
      return;
    case 'name.givenname':
      next.givenName = remove ? null : str(value);
      return;
    case 'name.familyname':
      next.familyName = remove ? null : str(value);
      return;
    case 'name.formatted':
      // Solo de respaldo del displayName: lo que mostramos sale de givenName y familyName.
      if (!remove && !next.displayName) next.displayName = str(value);
      return;
    case 'name': {
      if (remove) {
        next.givenName = null;
        next.familyName = null;
        return;
      }
      const n = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
      if ('givenName' in n) next.givenName = str(n.givenName);
      if ('familyName' in n) next.familyName = str(n.familyName);
      return;
    }
    case 'emails':
      if (remove) next.email = null;
      else next.email = pickEmail(Array.isArray(value) ? value : [value]) ?? next.email;
      return;
  }
  // emails[type eq "work"].value, emails[primary eq true].value, emails.value
  if (/^emails(\[[^\]]*\])?\.value$/i.test(path)) {
    next.email = remove ? null : str(value, 254);
    return;
  }
}

/** RFC 7644 §3.5.2 sobre una copia del estado. */
export function applyPatch(current: ScimState, body: unknown): ScimState {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const ops = b.Operations ?? b.operations;
  if (!Array.isArray(ops) || ops.length === 0) throw new ScimError(400, 'Operations is required.', 'invalidSyntax');
  if (ops.length > 100) throw new ScimError(400, 'Too many operations.', 'tooMany');
  const next: ScimState = { ...current };
  for (const raw of ops) {
    if (!raw || typeof raw !== 'object') throw new ScimError(400, 'Each operation must be an object.', 'invalidSyntax');
    const o = raw as Record<string, unknown>;
    const op = String(o.op ?? '').toLowerCase();
    if (op !== 'add' && op !== 'replace' && op !== 'remove') throw new ScimError(400, `Unsupported op "${String(o.op ?? '')}".`, 'invalidSyntax');
    const path = typeof o.path === 'string' && o.path.trim() ? o.path : null;
    if (path) {
      setAttr(next, path, o.value, op);
      continue;
    }
    if (op === 'remove') throw new ScimError(400, 'remove needs a path.', 'noTarget');
    if (!o.value || typeof o.value !== 'object' || Array.isArray(o.value)) throw new ScimError(400, 'value must be an object when there is no path.', 'invalidValue');
    for (const [key, value] of Object.entries(o.value as Record<string, unknown>)) {
      // Okta y Entra a veces anidan la extensión enterprise o mandan "name.givenName" como clave.
      if (key === SCIM_ENTERPRISE_SCHEMA || key === 'schemas' || key === 'id' || key === 'meta') continue;
      setAttr(next, key, value, op);
    }
  }
  return next;
}

// ---------- Filtros ----------

export type ScimFilter = { attr: 'userName' | 'externalId' | 'id' | 'email' | 'active' | 'displayName'; value: string };

/** `attr eq "valor"` (una sola condición). Otra cosa: 400 invalidFilter. */
export function parseFilter(raw: string | null): ScimFilter | null {
  if (!raw || !raw.trim()) return null;
  const m = /^\s*([A-Za-z.:\d[\]" ]+?)\s+eq\s+(?:"((?:[^"\\]|\\.)*)"|(true|false))\s*$/i.exec(raw);
  if (!m) throw new ScimError(400, 'Only "attribute eq value" filters are supported.', 'invalidFilter');
  const attr = stripUrn(m[1].trim()).toLowerCase();
  const value = m[2] !== undefined ? m[2].replace(/\\(.)/g, '$1') : m[3];
  if (attr === 'username') return { attr: 'userName', value };
  if (attr === 'externalid') return { attr: 'externalId', value };
  if (attr === 'id') return { attr: 'id', value };
  if (attr === 'displayname') return { attr: 'displayName', value };
  if (attr === 'active') return { attr: 'active', value: value.toLowerCase() };
  if (/^emails(\[[^\]]*\])?(\.value)?$/.test(attr)) return { attr: 'email', value };
  throw new ScimError(400, `Filtering by "${m[1].trim()}" is not supported.`, 'invalidFilter');
}

/** startIndex (desde 1) y count (tope MAX_PAGE) de la query. */
export function pageOf(params: URLSearchParams): { start: number; count: number } {
  const s = Number.parseInt(params.get('startIndex') ?? '1', 10);
  const c = Number.parseInt(params.get('count') ?? String(MAX_PAGE), 10);
  return { start: Number.isFinite(s) && s >= 1 ? s : 1, count: Number.isFinite(c) ? Math.min(Math.max(c, 0), MAX_PAGE) : MAX_PAGE };
}

// ---------- Recursos ----------

export interface ScimUserView {
  id: string;
  state: ScimState;
  accountEmail: string;
  createdAt: string;
  updatedAt: string;
}

export function isoOf(raw: string): string {
  const s = raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? raw : d.toISOString();
}

export function userResource(v: ScimUserView, base: string) {
  const s = v.state;
  const formatted = [s.givenName, s.familyName].filter(Boolean).join(' ') || null;
  return {
    schemas: [SCIM_USER_SCHEMA],
    id: v.id,
    ...(s.externalId ? { externalId: s.externalId } : {}),
    userName: s.userName,
    name: {
      ...(formatted ? { formatted } : {}),
      ...(s.givenName ? { givenName: s.givenName } : {}),
      ...(s.familyName ? { familyName: s.familyName } : {}),
    },
    ...(s.displayName || formatted ? { displayName: s.displayName ?? formatted } : {}),
    emails: [{ value: v.accountEmail, type: 'work', primary: true }],
    active: s.active,
    meta: { resourceType: 'User', created: isoOf(v.createdAt), lastModified: isoOf(v.updatedAt), location: `${base}/Users/${encodeURIComponent(v.id)}` },
  };
}

export function listResponse<T>(all: T[], start: number, count: number) {
  const page = all.slice(start - 1, start - 1 + count);
  return { schemas: [SCIM_LIST_SCHEMA], totalResults: all.length, startIndex: start, itemsPerPage: page.length, Resources: page };
}

export function serviceProviderConfig(base: string) {
  return {
    schemas: [SCIM_SPC_SCHEMA],
    documentationUri: 'https://zerosoft.ai/docs',
    patch: { supported: true },
    bulk: { supported: false, maxOperations: 0, maxPayloadSize: 0 },
    filter: { supported: true, maxResults: MAX_PAGE },
    changePassword: { supported: false },
    sort: { supported: false },
    etag: { supported: false },
    authenticationSchemes: [
      { type: 'oauthbearertoken', name: 'Bearer token', description: 'A workspace SCIM token from Settings, Workspace, SCIM.', primary: true },
    ],
    meta: { resourceType: 'ServiceProviderConfig', location: `${base}/ServiceProviderConfig` },
  };
}

export function userResourceType(base: string) {
  return {
    schemas: [SCIM_RT_SCHEMA],
    id: 'User',
    name: 'User',
    endpoint: '/Users',
    description: 'A person in the workspace',
    schema: SCIM_USER_SCHEMA,
    meta: { resourceType: 'ResourceType', location: `${base}/ResourceTypes/User` },
  };
}

const attr = (name: string, type: string, extra: Record<string, unknown> = {}) => ({
  name,
  type,
  multiValued: false,
  required: false,
  caseExact: false,
  mutability: 'readWrite',
  returned: 'default',
  uniqueness: 'none',
  ...extra,
});

export function userSchema(base: string) {
  return {
    schemas: [SCIM_SCHEMA_SCHEMA],
    id: SCIM_USER_SCHEMA,
    name: 'User',
    description: 'User account',
    attributes: [
      attr('userName', 'string', { required: true, uniqueness: 'server' }),
      attr('externalId', 'string', { caseExact: true }),
      attr('displayName', 'string'),
      attr('active', 'boolean'),
      {
        ...attr('name', 'complex'),
        subAttributes: [attr('formatted', 'string'), attr('givenName', 'string'), attr('familyName', 'string')],
      },
      {
        ...attr('emails', 'complex', { multiValued: true }),
        subAttributes: [attr('value', 'string'), attr('type', 'string'), attr('primary', 'boolean')],
      },
    ],
    meta: { resourceType: 'Schema', location: `${base}/Schemas/${SCIM_USER_SCHEMA}` },
  };
}
