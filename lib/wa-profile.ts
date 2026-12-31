/**
 * WhatsApp: el perfil propio de una línea de Lines o de una cuenta de Inbox, como Ajustes › Perfil de WhatsApp Web:
 * la foto, el nombre que ven los contactos y la info ("about"). Se lee del servidor de WhatsApp cada vez que se abre
 * (no se guarda acá) y se cambia ahí mismo. La foto llega del navegador ya recortada (cuadrada, JPEG) y va en base64
 * al servidor, que se la pasa a WhatsApp; la que devuelve WhatsApp se baja acá y viaja como data URL (la URL del
 * servidor de WhatsApp nunca llega al navegador). Server-only.
 */
import { ProviderError, phoneDigits, type GroupsProvider, type OwnProfilePatch } from './groups-provider';
import { safeFetch } from './safe-fetch';

/** Los topes de WhatsApp: 25 caracteres para el nombre, 139 para la info. */
export const PROFILE_NAME_MAX = 25;
export const PROFILE_ABOUT_MAX = 139;
/** La foto que manda el navegador (base64 de un JPEG de 640 px, unos 100 KB): con margen. */
export const PROFILE_PICTURE_MAX_BYTES = 1_500_000;
/** La foto que se baja de WhatsApp para mostrarla. */
const PICTURE_FETCH_MAX = 1_000_000;

export interface WaProfileDto {
  name: string;
  about: string;
  /** data URL de la foto, o '' sin foto (o si no se pudo bajar). */
  picture: string;
  /** El número de la cuenta, en dígitos. */
  phone: string;
}

export class WaProfileError extends Error {
  constructor(
    readonly code: 'unsupported' | 'not_connected' | 'invalid_input' | 'name_required' | 'too_long' | 'invalid_image' | 'send_failed',
    readonly status: number,
  ) {
    super(code);
  }
}

/** Cuenta caracteres como WhatsApp (un emoji es uno), no unidades de UTF-16. */
export function profileLength(text: string): number {
  return [...text].length;
}

const IMAGE_TYPES = /^image\/(jpeg|png|webp)$/;

/** Valida lo que pide el navegador: { name?, about?, picture?: { data, mimetype } | null }. */
export function cleanProfilePatch(raw: unknown): OwnProfilePatch {
  const body = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const out: OwnProfilePatch = {};
  if ('name' in body) {
    if (typeof body.name !== 'string') throw new WaProfileError('invalid_input', 400);
    const name = body.name.replace(/\s+/g, ' ').trim();
    if (!name) throw new WaProfileError('name_required', 400);
    if (profileLength(name) > PROFILE_NAME_MAX) throw new WaProfileError('too_long', 400);
    out.name = name;
  }
  if ('about' in body) {
    if (typeof body.about !== 'string') throw new WaProfileError('invalid_input', 400);
    // La info es de un renglón en WhatsApp.
    const about = body.about.replace(/\s+/g, ' ').trim();
    if (profileLength(about) > PROFILE_ABOUT_MAX) throw new WaProfileError('too_long', 400);
    out.about = about;
  }
  if ('picture' in body) {
    const p = body.picture;
    if (p === null) out.picture = null;
    else {
      const pic = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>;
      const data = typeof pic.data === 'string' ? pic.data.replace(/^data:[^,]*,/, '') : '';
      const mimetype = typeof pic.mimetype === 'string' ? pic.mimetype : '';
      if (!data || !IMAGE_TYPES.test(mimetype) || !/^[A-Za-z0-9+/]+=*$/.test(data) || data.length > PROFILE_PICTURE_MAX_BYTES) {
        throw new WaProfileError('invalid_image', 400);
      }
      out.picture = { data, mimetype };
    }
  }
  if (!Object.keys(out).length) throw new WaProfileError('invalid_input', 400);
  return out;
}

/** La foto como data URL: una data URL de imagen pasa tal cual; una https se baja (con tope). '' si no se pudo. */
export async function pictureDataUrl(url: string, fetcher: typeof safeFetch = safeFetch): Promise<string> {
  if (!url) return '';
  if (/^data:image\/(jpeg|png|webp|svg\+xml);/.test(url)) return url.length <= PICTURE_FETCH_MAX * 1.4 ? url : '';
  if (!/^https:\/\//.test(url)) return '';
  try {
    const res = await fetcher(url, {}, 8_000);
    if (!res.ok) return '';
    const type = (res.headers.get('content-type') ?? '').split(';')[0].trim();
    if (!IMAGE_TYPES.test(type)) return '';
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > PICTURE_FETCH_MAX) return '';
    return `data:${type};base64,${buf.toString('base64')}`;
  } catch {
    return '';
  }
}

function providerFailure(err: unknown): WaProfileError {
  if (err instanceof WaProfileError) return err;
  if (err instanceof ProviderError && err.code === 'not_connected') return new WaProfileError('not_connected', 409);
  if (err instanceof ProviderError && err.code === 'unsupported') return new WaProfileError('unsupported', 400);
  return new WaProfileError('send_failed', 502);
}

/** El perfil de la cuenta, leído del servidor de WhatsApp. */
export async function readOwnProfile(provider: GroupsProvider, phone: string): Promise<WaProfileDto> {
  if (!provider.caps.profile || !provider.ownProfile) throw new WaProfileError('unsupported', 400);
  let p;
  try {
    p = await provider.ownProfile(phoneDigits(phone));
  } catch (err) {
    throw providerFailure(err);
  }
  return {
    name: (p?.name ?? '').slice(0, 100),
    about: (p?.about ?? '').slice(0, 500),
    picture: await pictureDataUrl(p?.pictureUrl ?? ''),
    phone: phoneDigits(phone),
  };
}

/**
 * Cambia el perfil en WhatsApp y devuelve cómo quedó. Lo que se cambió se devuelve tal cual se pidió: el servidor de
 * WhatsApp puede tardar en dar el nombre o la foto nuevos.
 */
export async function saveOwnProfile(provider: GroupsProvider, phone: string, raw: unknown): Promise<WaProfileDto> {
  if (!provider.caps.profile || !provider.updateOwnProfile) throw new WaProfileError('unsupported', 400);
  const patch = cleanProfilePatch(raw);
  try {
    await provider.updateOwnProfile(patch);
  } catch (err) {
    throw providerFailure(err);
  }
  const now = await readOwnProfile(provider, phone).catch(() => null);
  return {
    name: patch.name ?? now?.name ?? '',
    about: patch.about ?? now?.about ?? '',
    picture:
      patch.picture === null ? '' : patch.picture ? `data:${patch.picture.mimetype};base64,${patch.picture.data}` : (now?.picture ?? ''),
    phone: phoneDigits(phone),
  };
}
