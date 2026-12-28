// SPDX-License-Identifier: LicenseRef-Zerosoft-EE
// Copyright (c) 2026 Zerosoft. Licensed under the Zerosoft Enterprise License (ee/LICENSE).

/**
 * SCIM 2.0 Groups (RFC 7643 §4.2 y RFC 7644 §3.5.2), sin base de datos.
 * Cubre lo que mandan Okta (Push Groups) y Microsoft Entra:
 * - filtros `displayName eq "…"`, `externalId eq "…"` e `id eq "…"`;
 * - PATCH con `op` en cualquier caja ("Add", "Remove", "Replace" de Entra),
 *   `value` como array de `{ value }`, `path: "members"` con o sin value, y
 *   `path: 'members[value eq "…"]'` (Okta y Entra para sacar a una persona);
 * - replace sin path con `{ id, displayName }` (Okta al renombrar).
 */

import { isoOf, ScimError, SCIM_RT_SCHEMA, SCIM_SCHEMA_SCHEMA } from './protocol';

export const SCIM_GROUP_SCHEMA = 'urn:ietf:params:scim:schemas:core:2.0:Group';

/** Tope de personas en un grupo por pedido: alcanza para un equipo de Track. */
export const MAX_GROUP_MEMBERS = 1000;

/** Lo que el IdP dice de un grupo. `members` son ids SCIM de Users. */
export interface ScimGroupState {
  displayName: string;
  externalId: string | null;
  members: string[];
}

function str(v: unknown, max = 200): string | null {
  if (typeof v !== 'string' && typeof v !== 'number') return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
}

/** Nombre de un equipo: una línea, hasta 200 caracteres (lo mismo que acepta Track). */
function cleanName(v: unknown): string | null {
  const s = str(v, 400);
  if (!s) return null;
  // eslint-disable-next-line no-control-regex
  const line = s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return line ? line.slice(0, 200) : null;
}

/** Ids de `[{ value }]` (o un solo objeto, o el id suelto), sin repetir. */
export function memberIds(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : raw === undefined || raw === null ? [] : [raw];
  const out: string[] = [];
  for (const item of list) {
    const id = item && typeof item === 'object' ? str((item as Record<string, unknown>).value, 100) : str(item, 100);
    if (id && !out.includes(id)) out.push(id);
  }
  if (out.length > MAX_GROUP_MEMBERS) throw new ScimError(400, `A group can carry up to ${MAX_GROUP_MEMBERS} members per request.`, 'tooMany');
  return out;
}

/** Estado a partir de un recurso Group completo (POST y PUT). */
export function groupFromResource(body: unknown): ScimGroupState {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new ScimError(400, 'The body must be a SCIM Group.', 'invalidSyntax');
  const b = body as Record<string, unknown>;
  const displayName = cleanName(b.displayName);
  if (!displayName) throw new ScimError(400, 'displayName is required.', 'invalidValue');
  return { displayName, externalId: str(b.externalId), members: memberIds(b.members) };
}

const GROUP_URN = `${SCIM_GROUP_SCHEMA}:`;

function stripUrn(path: string): string {
  return path.toLowerCase().startsWith(GROUP_URN.toLowerCase()) ? path.slice(GROUP_URN.length) : path;
}

/** `members[value eq "id"]` → id; otra cosa → null. */
export function memberFilterId(path: string): string | null {
  const m = /^members\s*\[\s*value\s+eq\s+"((?:[^"\\]|\\.)*)"\s*\]$/i.exec(path.trim());
  return m ? m[1].replace(/\\(.)/g, '$1') : null;
}

function applyAttr(next: ScimGroupState, rawPath: string, value: unknown, op: 'add' | 'replace' | 'remove'): void {
  const path = stripUrn(rawPath.trim());
  const filtered = memberFilterId(path);
  if (filtered !== null) {
    if (op === 'remove') {
      next.members = next.members.filter((m) => m !== filtered);
      return;
    }
    // replace sobre `members[value eq "x"]`: x sale y entra lo que venga en value.
    if (op === 'replace') {
      next.members = next.members.filter((m) => m !== filtered);
      for (const id of memberIds(value)) if (!next.members.includes(id)) next.members.push(id);
      return;
    }
    throw new ScimError(400, 'add does not take a member filter. Use path "members" with a value.', 'invalidPath');
  }
  switch (path.toLowerCase()) {
    case 'displayname': {
      if (op === 'remove') throw new ScimError(400, 'displayName is required.', 'mutability');
      const v = cleanName(value);
      if (!v) throw new ScimError(400, 'displayName is required.', 'invalidValue');
      next.displayName = v;
      return;
    }
    case 'externalid':
      next.externalId = op === 'remove' ? null : str(value);
      return;
    case 'members': {
      if (op === 'remove') {
        // Sin value se van todos (RFC 7644 §3.5.2.2); con value, solo esos (Entra).
        if (value === undefined || value === null) next.members = [];
        else {
          const gone = new Set(memberIds(value));
          next.members = next.members.filter((m) => !gone.has(m));
        }
        return;
      }
      const ids = memberIds(value);
      if (op === 'replace') next.members = ids;
      else for (const id of ids) if (!next.members.includes(id)) next.members.push(id);
      if (next.members.length > MAX_GROUP_MEMBERS) throw new ScimError(400, `A group can have up to ${MAX_GROUP_MEMBERS} members.`, 'tooMany');
      return;
    }
    case 'id':
    case 'schemas':
    case 'meta':
      return;
  }
  throw new ScimError(400, `Unsupported path "${rawPath}".`, 'invalidPath');
}

/** RFC 7644 §3.5.2 sobre una copia del estado del grupo. */
export function applyGroupPatch(current: ScimGroupState, body: unknown): ScimGroupState {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const ops = b.Operations ?? b.operations;
  if (!Array.isArray(ops) || ops.length === 0) throw new ScimError(400, 'Operations is required.', 'invalidSyntax');
  if (ops.length > 100) throw new ScimError(400, 'Too many operations.', 'tooMany');
  const next: ScimGroupState = { ...current, members: [...current.members] };
  for (const raw of ops) {
    if (!raw || typeof raw !== 'object') throw new ScimError(400, 'Each operation must be an object.', 'invalidSyntax');
    const o = raw as Record<string, unknown>;
    const op = String(o.op ?? '').toLowerCase();
    if (op !== 'add' && op !== 'replace' && op !== 'remove') throw new ScimError(400, `Unsupported op "${String(o.op ?? '')}".`, 'invalidSyntax');
    const path = typeof o.path === 'string' && o.path.trim() ? o.path : null;
    if (path) {
      applyAttr(next, path, o.value, op);
      continue;
    }
    if (op === 'remove') throw new ScimError(400, 'remove needs a path.', 'noTarget');
    if (!o.value || typeof o.value !== 'object' || Array.isArray(o.value)) throw new ScimError(400, 'value must be an object when there is no path.', 'invalidValue');
    for (const [key, value] of Object.entries(o.value as Record<string, unknown>)) applyAttr(next, key, value, op);
  }
  return next;
}

// ---------- Filtros ----------

export type ScimGroupFilter = { attr: 'displayName' | 'externalId' | 'id'; value: string };

/** `displayName eq "…"`, `externalId eq "…"` o `id eq "…"`. Otra cosa: 400 invalidFilter. */
export function parseGroupFilter(raw: string | null): ScimGroupFilter | null {
  if (!raw || !raw.trim()) return null;
  const m = /^\s*([A-Za-z.:\d]+?)\s+eq\s+"((?:[^"\\]|\\.)*)"\s*$/i.exec(raw);
  if (!m) throw new ScimError(400, 'Only "attribute eq value" filters are supported.', 'invalidFilter');
  const attr = stripUrn(m[1].trim()).toLowerCase();
  const value = m[2].replace(/\\(.)/g, '$1');
  if (attr === 'displayname') return { attr: 'displayName', value };
  if (attr === 'externalid') return { attr: 'externalId', value };
  if (attr === 'id') return { attr: 'id', value };
  throw new ScimError(400, `Filtering groups by "${m[1].trim()}" is not supported.`, 'invalidFilter');
}

/** `excludedAttributes=members` (Entra) o `attributes=` sin members: la respuesta va sin la lista. */
export function wantsMembers(params: URLSearchParams): boolean {
  const list = (v: string | null) => (v ?? '').split(',').map((s) => stripUrn(s.trim()).toLowerCase()).filter(Boolean);
  if (list(params.get('excludedAttributes')).includes('members')) return false;
  const only = list(params.get('attributes'));
  return only.length === 0 || only.includes('members');
}

// ---------- Recursos ----------

export interface ScimGroupView {
  id: string;
  displayName: string;
  externalId: string | null;
  /** id SCIM del User y lo que se muestra (email). */
  members: Array<{ id: string; display: string }>;
  createdAt: string;
  updatedAt: string;
}

export function groupResource(v: ScimGroupView, base: string, withMembers = true) {
  return {
    schemas: [SCIM_GROUP_SCHEMA],
    id: v.id,
    ...(v.externalId ? { externalId: v.externalId } : {}),
    displayName: v.displayName,
    ...(withMembers
      ? { members: v.members.map((m) => ({ value: m.id, display: m.display, $ref: `${base}/Users/${encodeURIComponent(m.id)}`, type: 'User' })) }
      : {}),
    meta: { resourceType: 'Group', created: isoOf(v.createdAt), lastModified: isoOf(v.updatedAt), location: `${base}/Groups/${encodeURIComponent(v.id)}` },
  };
}

export function groupResourceType(base: string) {
  return {
    schemas: [SCIM_RT_SCHEMA],
    id: 'Group',
    name: 'Group',
    endpoint: '/Groups',
    description: 'A Track team in the workspace',
    schema: SCIM_GROUP_SCHEMA,
    meta: { resourceType: 'ResourceType', location: `${base}/ResourceTypes/Group` },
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

export function groupSchema(base: string) {
  return {
    schemas: [SCIM_SCHEMA_SCHEMA],
    id: SCIM_GROUP_SCHEMA,
    name: 'Group',
    description: 'Group, mapped to a Track team',
    attributes: [
      attr('displayName', 'string', { required: true, uniqueness: 'server' }),
      attr('externalId', 'string', { caseExact: true }),
      {
        ...attr('members', 'complex', { multiValued: true }),
        subAttributes: [
          attr('value', 'string', { mutability: 'immutable' }),
          attr('display', 'string', { mutability: 'readOnly' }),
          attr('$ref', 'reference', { mutability: 'immutable', referenceTypes: ['User'] }),
          attr('type', 'string', { mutability: 'immutable', canonicalValues: ['User'] }),
        ],
      },
    ],
    meta: { resourceType: 'Schema', location: `${base}/Schemas/${SCIM_GROUP_SCHEMA}` },
  };
}
