/**
 * CRM: nombres de las opciones de fábrica (Lifecycle stage, Lead status, Deal
 * type…) en todos los idiomas, para que una opción propia no se llame igual que
 * una de fábrica: la IA, el import y los filtros buscan por nombre y por clave,
 * y dos opciones con el mismo nombre se confunden. Server-only (lee los
 * mensajes); se importa solo al editar opciones.
 */
import en from '@/messages/en/crm.json';
import es from '@/messages/es/crm.json';
import pt from '@/messages/pt/crm.json';
import { BUILTIN_OPTIONS, type OptionProperty } from './crm-property-options-shared';

const ENUMS: Array<Record<string, Record<string, string>>> = [en.enums, es.enums, pt.enums];

/**
 * Minúsculas, sin acentos, sin caracteres invisibles ni de ancho completo y sin
 * espacios de más: "Clienté ", "Ｃliente" y "cliente" son el mismo nombre.
 */
export function normalizeOptionName(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/[\p{M}\p{Cf}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** La clave y el nombre traducido (en, es, pt) de una opción de fábrica, normalizados. */
export function builtinOptionNames(prop: OptionProperty, value: string): string[] {
  const names = [value, ...ENUMS.map((e) => e[prop]?.[value] ?? '')].filter(Boolean);
  return [...new Set(names.map(normalizeOptionName))];
}

/** Todas las de fábrica de una propiedad: clave → sus nombres normalizados. */
export function builtinNamesOf(prop: OptionProperty): Map<string, string[]> {
  return new Map(BUILTIN_OPTIONS[prop].map((v) => [v, builtinOptionNames(prop, v)]));
}
