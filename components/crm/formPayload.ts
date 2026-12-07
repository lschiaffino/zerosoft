/**
 * Formularios de alta del CRM (contacto, empresa, deal): FormData → body del
 * POST. Puro, sin React, para testearlo y usarlo desde server o client.
 */
import type { CrmCustomFieldType } from '@/lib/schema/types';
import { normalizeFieldUrl } from '@/lib/crm-custom-fields';
import { builtinField, type CreateFormEntity, type ResolvedCreateField } from '@/lib/crm-create-form-shared';

export interface CustomFieldDef {
  name: string;
  label: string;
  type: CrmCustomFieldType;
  /** Opciones (select, multiselect) o [moneda] (currency). */
  options: string[];
  /** Personas elegibles para el tipo user (id + nombre). */
  choices?: Array<{ value: string; label: string }>;
}

export const CUSTOM_PREFIX = 'custom.';

function str(fd: FormData, key: string): string | undefined {
  const v = fd.get(key);
  return typeof v === 'string' && v.trim() ? v.trim() : undefined;
}

/** Campos propios: `custom.<name>` con el tipo de cada definición. Vacíos se omiten. */
export function readCustomFields(fd: FormData, defs: CustomFieldDef[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const f of defs) {
    const key = CUSTOM_PREFIX + f.name;
    if (f.type === 'boolean') {
      if (fd.get(key) !== null) out[f.name] = true;
      continue;
    }
    if (f.type === 'multiselect') {
      const picked = fd.getAll(key).filter((v): v is string => typeof v === 'string' && f.options.includes(v));
      if (picked.length) out[f.name] = f.options.filter((o) => picked.includes(o));
      continue;
    }
    const v = str(fd, key);
    if (v === undefined) continue;
    if (f.type === 'number' || f.type === 'currency') {
      const n = Number(v);
      if (Number.isFinite(n)) out[f.name] = n;
    } else if (f.type === 'url') {
      out[f.name] = normalizeFieldUrl(v);
    } else if (f.type === 'datetime') {
      // datetime-local: la hora local del navegador → el instante en ISO UTC.
      const d = new Date(v);
      if (!Number.isNaN(d.getTime())) out[f.name] = d.toISOString();
    } else {
      out[f.name] = v;
    }
  }
  return out;
}

export function contactPayload(fd: FormData, customFields: CustomFieldDef[]) {
  return {
    firstName: str(fd, 'firstName'),
    lastName: str(fd, 'lastName'),
    email: str(fd, 'email'),
    phone: str(fd, 'phone'),
    jobTitle: str(fd, 'jobTitle'),
    website: str(fd, 'website'),
    city: str(fd, 'city'),
    country: str(fd, 'country'),
    mobilePhone: str(fd, 'mobilePhone'),
    linkedinUrl: str(fd, 'linkedinUrl'),
    streetAddress: str(fd, 'streetAddress'),
    state: str(fd, 'state'),
    postalCode: str(fd, 'postalCode'),
    lifecycleStage: str(fd, 'lifecycleStage') ?? 'lead',
    leadStatus: str(fd, 'leadStatus') ?? 'new',
    source: str(fd, 'source'),
    companyId: str(fd, 'companyId') ?? null,
    custom: readCustomFields(fd, customFields),
  };
}

/**
 * Dominio a partir de lo que escribieron (o del sitio web si el dominio quedó
 * vacío): sin protocolo, sin www, sin ruta. "https://www.Acme.com/x" → "acme.com".
 */
export function deriveDomain(domain: string | undefined, website: string | undefined): string | undefined {
  const raw = (domain || website || '').trim().toLowerCase();
  if (!raw) return undefined;
  const host = raw
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .split(/[/?#]/)[0]
    .replace(/^www\./, '')
    .replace(/:\d+$/, '');
  return host || undefined;
}

export function companyPayload(fd: FormData) {
  const website = str(fd, 'website');
  const employees = str(fd, 'employees');
  return {
    name: str(fd, 'name') ?? '',
    domain: deriveDomain(str(fd, 'domain'), website) ?? '',
    industry: str(fd, 'industry') ?? '',
    employees: employees !== undefined && Number.isFinite(Number(employees)) ? Number(employees) : null,
    phone: str(fd, 'phone') ?? '',
    website: website ?? '',
    city: str(fd, 'city') ?? '',
    country: str(fd, 'country') ?? '',
    lifecycleStage: str(fd, 'lifecycleStage') ?? 'lead',
  };
}

/**
 * Etapas elegibles al crear un deal: las abiertas (si no hay, todas). Con
 * `createStageIds` (la regla "crear solo en estas etapas" del pipeline, para
 * quien la cumple), solo esas: abiertas primero, si no las elegidas cerradas.
 */
export function creatableStages<S extends { id: string; is_won: number; is_lost: number }>(
  pipeline: { stages: S[]; createStageIds?: string[] | null } | undefined,
): S[] {
  const ids = pipeline?.createStageIds;
  const all = (pipeline?.stages ?? []).filter((s) => !ids || ids.includes(s.id));
  const open = all.filter((s) => !s.is_won && !s.is_lost);
  return open.length ? open : all;
}

export function dealPayload(fd: FormData, fixedContactId?: string) {
  const amount = str(fd, 'amount');
  const contactId = fixedContactId ?? str(fd, 'contactId');
  const source = str(fd, 'source');
  const description = str(fd, 'description');
  return {
    pipelineId: str(fd, 'pipelineId') ?? '',
    stageId: str(fd, 'stageId') ?? '',
    name: str(fd, 'name') ?? '',
    amount: amount && Number.isFinite(Number(amount)) ? Number(amount) : 0,
    currency: (str(fd, 'currency') ?? 'USD').toUpperCase(),
    closeDate: str(fd, 'closeDate') ?? null,
    priority: str(fd, 'priority') ?? 'medium',
    ...(source ? { source } : {}),
    ...(description ? { description } : {}),
    ...(contactId ? { contactIds: [contactId] } : {}),
  };
}

/**
 * Valores de las propiedades del formulario de alta configurable
 * (lib/crm-create-form-shared.ts) para el body del POST. Lee solo las
 * claves de `fields`; los vacíos se omiten (el server pone sus valores por
 * defecto). Personalizadas en `custom`; el contacto de un deal, en contactIds.
 */
export function createFormBody(
  entity: CreateFormEntity,
  fd: FormData,
  fields: ReadonlyArray<Pick<ResolvedCreateField, 'key' | 'custom'>>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const customDefs: CustomFieldDef[] = [];
  for (const f of fields) {
    if (f.custom) {
      customDefs.push({
        name: f.custom.name,
        label: f.custom.label,
        type: f.custom.type as CrmCustomFieldType,
        options: f.custom.options,
      });
      continue;
    }
    const def = builtinField(entity, f.key);
    if (!def) continue;
    const v = str(fd, f.key);
    if (v === undefined) continue;
    if (def.input === 'number') {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0) out[f.key] = f.key === 'employees' ? Math.round(n) : n;
    } else if (def.input === 'contact') {
      out.contactIds = [v];
    } else if (def.input === 'currency') {
      out[f.key] = v.toUpperCase();
    } else if (def.input === 'url') {
      out[f.key] = normalizeFieldUrl(v);
    } else {
      out[f.key] = v;
    }
  }
  if (customDefs.length) {
    const custom = readCustomFields(fd, customDefs);
    if (Object.keys(custom).length) out.custom = custom;
  }
  return out;
}
