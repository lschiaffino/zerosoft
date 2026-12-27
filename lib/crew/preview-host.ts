/**
 * Crew: el host de la vista previa privada. Sin DB ni imports de Node: lo usan el middleware, la ruta del proxy y
 * la del workspace.
 *
 * La vista previa nunca sale por zerosoft.ai: el dev server de un workspace corre código que escribió un agente, y en
 * el mismo origen podría leer la sesión de la app o escribirle cookies. Sale por otro host, que solo sirve el proxy
 * (next.config.mjs lo reescribe entero a /api/crew/preview-proxy):
 *
 * - CREW_PREVIEW_HOST=crew-preview.zerosoft-preview.app: un solo host para todas las vistas previas.
 * - CREW_PREVIEW_HOST=*.crew-preview.zerosoft-preview.app: un subdominio por workspace (<id>.crew-preview…), así dos
 *   vistas previas abiertas a la vez en el mismo navegador nunca se mezclan. Pide un dominio comodín en Vercel.
 *
 * El primer label del host (o del sufijo, con comodín) tiene que ser `crew-preview`: next.config.mjs y el matcher
 * del middleware reconocen el host por ese nombre, porque se arman en el build y no leen variables en runtime. Puede
 * llevar puerto (crew-preview.localhost:3101 en los e2e). Sin la variable, la vista previa no se puede prender.
 */

export const PREVIEW_HOST_LABEL = 'crew-preview';

/** El patrón de host que reconocen next.config.mjs y el middleware (mantener igual a PREVIEW_HOST_RE de allá). */
export const PREVIEW_HOST_RE = /^(?:[a-z0-9-]+\.)?crew-preview\.[a-z0-9.-]+$/;

export interface PreviewHostConfig {
  /** Host sin el `*.` (con puerto si lo tiene): crew-preview.example.app[:port]. */
  base: string;
  /** Un subdominio por workspace. */
  wildcard: boolean;
  /** http solo para localhost (dev y e2e). */
  protocol: 'https:' | 'http:';
}

function bare(host: string): string {
  return host.toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
}

export function previewHostConfig(raw = process.env.CREW_PREVIEW_HOST): PreviewHostConfig | null {
  let v = (raw ?? '').trim().toLowerCase();
  if (!v) return null;
  v = v.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const wildcard = v.startsWith('*.');
  if (wildcard) v = v.slice(2);
  if (!/^[a-z0-9.-]+(:\d{1,5})?$/.test(v)) return null;
  const host = bare(v);
  if (!host.startsWith(`${PREVIEW_HOST_LABEL}.`) || !PREVIEW_HOST_RE.test(host)) return null;
  const local = host === 'localhost' || host.endsWith('.localhost');
  return { base: v, wildcard, protocol: local ? 'http:' : 'https:' };
}

/** Un id de workspace que puede ir como label de DNS (los ids son UUID en minúscula). */
function labelOk(id: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,62}$/.test(id) && !id.endsWith('-');
}

/** El origen de la vista previa de un workspace, o null si no está configurado. */
export function previewOrigin(workspaceId: string, cfg = previewHostConfig()): string | null {
  if (!cfg) return null;
  if (cfg.wildcard && !labelOk(workspaceId)) return null;
  return `${cfg.protocol}//${cfg.wildcard ? `${workspaceId}.${cfg.base}` : cfg.base}`;
}

/**
 * ¿Es un pedido al host de la vista previa? Devuelve el workspace del subdominio (con comodín) o '' (host único).
 * null si el host no es el configurado.
 */
export function previewHostMatch(rawHost: string | null | undefined, cfg = previewHostConfig()): { workspaceId: string } | null {
  if (!cfg || !rawHost) return null;
  const host = bare(rawHost);
  const base = bare(cfg.base);
  if (!cfg.wildcard) return host === base ? { workspaceId: '' } : null;
  if (!host.endsWith(`.${base}`)) return null;
  const label = host.slice(0, -(base.length + 1));
  return labelOk(label) ? { workspaceId: label } : null;
}

/** ¿Parece el host de la vista previa? (el middleware lo deja pasar sin tocar: next.config lo reescribe al proxy). */
export function looksLikePreviewHost(rawHost: string | null | undefined): boolean {
  return Boolean(rawHost) && PREVIEW_HOST_RE.test(bare(rawHost ?? ''));
}

/**
 * ¿El host de la vista previa es del mismo sitio que la app? (mismo dominio registrable, aproximado por los dos
 * últimos labels). Si lo es, la vista previa corre con origen opaco (sin allow-same-origin): con su propio origen
 * podría escribir cookies para todo el dominio de la app desde JavaScript.
 */
export function previewSameSite(appHost: string, cfg = previewHostConfig()): boolean {
  if (!cfg) return true;
  const tail = (h: string) => bare(h).split('.').slice(-2).join('.');
  return tail(appHost) === tail(cfg.base);
}

/** El sandbox de la vista previa: el atributo del iframe y la CSP del proxy dicen lo mismo. */
export function previewSandbox(sameSite: boolean): string {
  return ['allow-scripts', 'allow-forms', 'allow-popups', 'allow-modals', 'allow-downloads', ...(sameSite ? [] : ['allow-same-origin'])].join(' ');
}
