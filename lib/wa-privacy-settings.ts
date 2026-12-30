/**
 * WhatsApp: Ajustes › Privacidad de una línea de Lines o de una cuenta de Inbox, como en WhatsApp Web: quién ve la
 * última vez y si estás en línea, la foto de perfil y la info, quién te puede agregar a grupos y las confirmaciones de
 * lectura. Se lee del servidor de WhatsApp cada vez que se abre (no se guarda acá, salvo las confirmaciones de
 * lectura, que ya guarda lib/wa-privacy.ts para explicar las tildes) y se cambia ahí mismo.
 *
 * Evolution cambia los seis a la vez: se leen los actuales, se cambia el pedido y se mandan todos. "Mis contactos
 * excepto…" se puede dejar como está pero no elegir desde acá: la lista de excepciones vive en el teléfono.
 * Server-only.
 */
import { ProviderError, type FullPrivacySettings, type GroupsProvider } from './groups-provider';
import { refreshPrivacy, type WaPrivacyApp } from './wa-privacy';

export type WaPrivacyDto = FullPrivacySettings;

export class WaPrivacyError extends Error {
  constructor(
    readonly code: 'unsupported' | 'not_connected' | 'invalid_input' | 'unknown_current' | 'send_failed',
    readonly status: number,
  ) {
    super(code);
  }
}

/**
 * Lo que se puede elegir desde acá en cada campo ("excepto…" no: se elige en el teléfono). Las claves van entre
 * comillas: son los campos del cuerpo de POST /api/groups/privacy y el test del esquema MCP las busca acá.
 */
export const PRIVACY_CHOICES = {
  'last': ['all', 'contacts', 'none'],
  'online': ['all', 'match_last_seen'],
  'profile': ['all', 'contacts', 'none'],
  'status': ['all', 'contacts', 'none'],
  'groupadd': ['all', 'contacts'],
  'readreceipts': ['all', 'none'],
} as const satisfies { [K in keyof FullPrivacySettings]: readonly FullPrivacySettings[K][] };

export type PrivacyField = keyof typeof PRIVACY_CHOICES;
export const PRIVACY_FIELDS = Object.keys(PRIVACY_CHOICES) as PrivacyField[];

/** Valida lo que pide el navegador: uno o más campos con un valor que se puede elegir. */
export function cleanPrivacyPatch(raw: unknown): Partial<FullPrivacySettings> {
  const body = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out: Record<string, string> = {};
  for (const k of Object.keys(body)) {
    if (!(PRIVACY_FIELDS as string[]).includes(k)) throw new WaPrivacyError('invalid_input', 400);
    const v = body[k];
    if (typeof v !== 'string' || !(PRIVACY_CHOICES[k as PrivacyField] as readonly string[]).includes(v)) throw new WaPrivacyError('invalid_input', 400);
    out[k] = v;
  }
  if (!Object.keys(out).length) throw new WaPrivacyError('invalid_input', 400);
  return out as Partial<FullPrivacySettings>;
}

function providerFailure(err: unknown): WaPrivacyError {
  if (err instanceof WaPrivacyError) return err;
  if (err instanceof ProviderError && err.code === 'not_connected') return new WaPrivacyError('not_connected', 409);
  if (err instanceof ProviderError && err.code === 'unsupported') return new WaPrivacyError('unsupported', 400);
  return new WaPrivacyError('send_failed', 502);
}

/** La privacidad de la cuenta, leída del servidor de WhatsApp. */
export async function readPrivacy(provider: GroupsProvider): Promise<WaPrivacyDto> {
  if (!provider.fullPrivacy || !provider.updatePrivacy) throw new WaPrivacyError('unsupported', 400);
  let now: FullPrivacySettings | null;
  try {
    now = await provider.fullPrivacy();
  } catch (err) {
    throw providerFailure(err);
  }
  if (!now) throw new WaPrivacyError('unknown_current', 502);
  return now;
}

/**
 * Cambia lo pedido y devuelve cómo quedó. Con las confirmaciones de lectura, también actualiza lo que la app guarda
 * de ellas (`app` e `id`: la línea o la cuenta).
 */
export async function savePrivacy(provider: GroupsProvider, raw: unknown, target?: { app: WaPrivacyApp; id: string }): Promise<WaPrivacyDto> {
  const patch = cleanPrivacyPatch(raw);
  const current = await readPrivacy(provider);
  const next: FullPrivacySettings = { ...current, ...patch };
  if (PRIVACY_FIELDS.every((k) => next[k] === current[k])) return current;
  try {
    await provider.updatePrivacy!(next);
  } catch (err) {
    throw providerFailure(err);
  }
  if (target && patch.readreceipts) await refreshPrivacy(target.app, target.id, provider).catch(() => null);
  return next;
}
