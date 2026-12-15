/**
 * Definiciones de propiedades para la API v1 (como /crm/v3/properties de
 * HubSpot): las de fábrica salen del mismo esquema zod que valida el alta,
 * así nunca se desalinean, y las propias salen de Settings › Data, sin las
 * que la key tiene ocultas por permisos de campo.
 */
import { z } from 'zod';
import { companyCreateSchema, contactCreateSchema, dealCreateSchema, leadCreateSchema } from './crm-schema';
import { fieldAccessFor, type FieldViewer, type FieldWithAccess } from './crm-field-perms';
import { isComputedField } from './crm-calc-shared';
import { fieldCurrency, fieldOptions } from './crm-custom-fields';

export const PROPERTY_OBJECTS = ['contacts', 'companies', 'deals', 'leads'] as const;
export type PropertyObject = (typeof PROPERTY_OBJECTS)[number];

const CREATE_SCHEMAS = {
  contacts: contactCreateSchema,
  companies: companyCreateSchema,
  deals: dealCreateSchema,
  leads: leadCreateSchema,
} as const;

export interface ApiProperty {
  /** Clave en el cuerpo: `firstName` para las de fábrica, `custom.<name>` para las propias. */
  field: string;
  name: string;
  label: string;
  type: string;
  builtIn: boolean;
  required: boolean;
  readOnly: boolean;
  nullable?: boolean;
  options?: string[];
  maxLength?: number;
  group?: string;
  description?: string;
  unique?: boolean;
  calculated?: boolean;
  currency?: string;
}

interface JsonProp {
  type?: string;
  enum?: string[];
  const?: string;
  maxLength?: number;
  anyOf?: JsonProp[];
  items?: JsonProp;
}

/** "firstName" → "First name"; "linkedinUrl" → "Linkedin URL". */
export function humanLabel(name: string): string {
  const special: Record<string, string> = { id: 'ID', ids: 'IDs', url: 'URL' };
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(' ')
    .map((w, i) => {
      const l = w.toLowerCase();
      if (special[l]) return special[l];
      return i === 0 ? l[0].toUpperCase() + l.slice(1) : l;
    })
    .join(' ');
}

function builtInProperty(name: string, prop: JsonProp, required: boolean): ApiProperty {
  const variants = prop.anyOf ?? [prop];
  const nullable = variants.some((v) => v.type === 'null');
  const main = variants.find((v) => v.type !== 'null' && v.const === undefined) ?? variants[0];
  const options = main.enum;
  const type = options ? 'enumeration' : main.type === 'array' ? `${main.items?.type ?? 'string'}[]` : (main.type ?? 'string');
  return {
    field: name,
    name,
    label: humanLabel(name),
    type,
    builtIn: true,
    required,
    readOnly: false,
    ...(nullable ? { nullable } : {}),
    ...(options ? { options } : {}),
    ...(main.maxLength ? { maxLength: main.maxLength } : {}),
  };
}

/** Propiedades de fábrica de un objeto (sin `custom`, que es el contenedor de las propias). */
export function builtInProperties(object: PropertyObject): ApiProperty[] {
  const json = z.toJSONSchema(CREATE_SCHEMAS[object], { unrepresentable: 'any', io: 'input' }) as {
    properties: Record<string, JsonProp>;
    required?: string[];
  };
  const required = new Set(json.required ?? []);
  return Object.entries(json.properties)
    .filter(([name]) => name !== 'custom')
    .map(([name, prop]) => builtInProperty(name, prop, required.has(name)));
}

/** Todas las propiedades que la key ve en un objeto: las de fábrica y después las propias, en su orden. */
export async function apiProperties(viewer: FieldViewer, object: PropertyObject): Promise<ApiProperty[]> {
  const { visible } = await fieldAccessFor(viewer, object);
  return [...builtInProperties(object), ...visible.map(customApiProperty)];
}

/** Una propiedad propia en la forma de la API. */
export function customApiProperty(f: FieldWithAccess): ApiProperty {
  const calculated = isComputedField(f);
  const options = f.type === 'select' || f.type === 'multiselect' ? fieldOptions(f) : undefined;
  return {
    field: `custom.${f.name}`,
    name: f.name,
    label: f.label,
    type: f.type,
    builtIn: false,
    required: false,
    readOnly: calculated || f.access !== 'edit',
    ...(options ? { options } : {}),
    ...(f.type === 'currency' ? { currency: fieldCurrency(f) } : {}),
    group: f.group_name ?? '',
    description: f.description ?? '',
    unique: !!f.is_unique,
    calculated,
  };
}
