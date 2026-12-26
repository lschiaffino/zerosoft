/**
 * Crew: quién puede ver la vista previa privada de un workspace. Server-only.
 *
 * El host de la vista previa (lib/crew/preview-host.ts) no recibe la sesión de zerosoft.ai, a propósito. La entrada
 * es un pase firmado de un minuto que arma la API del workspace para su dueña (GET /api/crew/workspaces/<id>/preview);
 * el proxy lo cambia por una cookie propia de ese host (firmada, httpOnly, 8 horas) y en cada pedido vuelve a mirar
 * en la base, con caché de 30 segundos por instancia y sin escribir nada:
 * - que el workspace exista, esté listo y sea de esa persona en ese workspace del equipo;
 * - que la persona siga en el equipo (o sea su dueña) y no esté suspendida;
 * - que la sesión de zerosoft.ai con la que se pidió el pase siga abierta (cerrar sesión corta la vista previa).
 *
 * Las firmas usan una clave derivada de NEXTAUTH_SECRET solo para esto; sin ella no hay vista previa.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { getDb, getUserById } from '../db';
import { getSessionRow, sessionState } from '../account-security';
import { isActiveMember } from '../teams';
import { getWorkspace } from '../workspace';
import { CrewError } from './types';

/** Lo que dice un pase o una cookie: workspace de Crew, workspace del equipo, persona, sesión y vencimiento. */
export interface PreviewClaims {
  /** Id del workspace de Crew. */
  w: string;
  /** Workspace del equipo (id del owner). */
  ws: string;
  /** La persona. */
  p: string;
  /** La sesión de zerosoft.ai ('' en modo demo, sin sesión del servidor). */
  s: string;
  /** Vencimiento, epoch en segundos. */
  e: number;
  /** Qué es: pase de entrada o cookie. */
  k: 'enter' | 'cookie';
  /** Al azar: dos pases nunca son iguales. */
  n?: string;
}

export const ENTER_TTL_SEC = 60;
export const COOKIE_TTL_SEC = 8 * 60 * 60;
const ACCESS_TTL_MS = 30_000;

function secret(): Buffer {
  const base = process.env.NEXTAUTH_SECRET ?? '';
  if (base.length < 8) throw new CrewError('preview_not_configured', 503);
  return createHmac('sha256', base).update('zerosoft|crew-preview|v1').digest();
}

const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');

function mac(data: string): string {
  return createHmac('sha256', secret()).update(data).digest('base64url');
}

export function signClaims(c: PreviewClaims): string {
  const body = b64(JSON.stringify(c));
  return `${body}.${mac(body)}`;
}

/** Las claims de un pase o cookie si la firma vale, es del tipo pedido y no venció; null si no. */
export function verifyClaims(token: string | null | undefined, kind: PreviewClaims['k'], now = Date.now()): PreviewClaims | null {
  if (!token || token.length > 2048) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = Buffer.from(token.slice(dot + 1));
  let want: Buffer;
  try {
    want = Buffer.from(mac(body));
  } catch {
    return null;
  }
  if (sig.length !== want.length || !timingSafeEqual(sig, want)) return null;
  let c: PreviewClaims;
  try {
    c = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as PreviewClaims;
  } catch {
    return null;
  }
  if (!c || c.k !== kind || typeof c.w !== 'string' || typeof c.ws !== 'string' || typeof c.p !== 'string' || typeof c.s !== 'string') return null;
  if (typeof c.e !== 'number' || c.e * 1000 <= now) return null;
  return c;
}

export function enterToken(a: { w: string; ws: string; p: string; s: string }, now = Date.now()): string {
  return signClaims({ ...a, e: Math.floor(now / 1000) + ENTER_TTL_SEC, k: 'enter', n: randomBytes(9).toString('base64url') });
}

export function cookieToken(c: PreviewClaims, now = Date.now()): string {
  return signClaims({ w: c.w, ws: c.ws, p: c.p, s: c.s, e: Math.floor(now / 1000) + COOKIE_TTL_SEC, k: 'cookie' });
}

/**
 * Pases ya usados (por instancia, hasta que vencen): un pase entra una sola vez. Entre instancias el minuto de vida
 * es el límite.
 */
const usedPasses = new Map<string, number>();

export function consumePass(c: PreviewClaims, now = Date.now()): boolean {
  for (const [k, exp] of usedPasses) if (exp * 1000 <= now) usedPasses.delete(k);
  const key = `${c.w}|${c.n ?? ''}|${c.e}`;
  if (usedPasses.has(key)) return false;
  usedPasses.set(key, c.e);
  return true;
}

/** Clave del portero de la VM (lib/crew/preview-gate.ts): solo el servidor la conoce, una por VM. */
export function gateKey(sandboxName: string): string {
  return createHmac('sha256', secret()).update(`gate|${sandboxName}`).digest('hex');
}

export interface PreviewTarget {
  sandboxName: string;
  workspaceId: string;
}

type AccessResult = { ok: true; target: PreviewTarget } | { ok: false; status: 403 };

const accessCache = new Map<string, { until: number; result: AccessResult }>();

/** Para los tests: olvidar lo que se sabía de cada acceso. */
export function resetPreviewAccessCache(): void {
  accessCache.clear();
}

/**
 * ¿Estas claims (ya verificadas) dejan ver la vista previa? Solo lecturas, con caché corta. Por ahora la única
 * persona con acceso es la dueña del workspace de Crew: si algún día se comparten, es acá.
 */
export async function previewAccess(c: PreviewClaims, now = Date.now()): Promise<AccessResult> {
  const key = `${c.w}|${c.ws}|${c.p}|${c.s}`;
  const hit = accessCache.get(key);
  if (hit && hit.until > now) return hit.result;
  const result = await checkAccess(c, now);
  accessCache.set(key, { until: now + ACCESS_TTL_MS, result });
  if (accessCache.size > 2000) accessCache.delete(accessCache.keys().next().value as string);
  return result;
}

async function checkAccess(c: PreviewClaims, now: number): Promise<AccessResult> {
  const deny: AccessResult = { ok: false, status: 403 };
  const row = (await getDb()
    .prepare('SELECT id, workspace_id, person_id, status, sandbox_name FROM crew_workspaces WHERE id = ?')
    .get(c.w)) as { id: string; workspace_id: string; person_id: string; status: string; sandbox_name: string } | undefined;
  if (!row || row.workspace_id !== c.ws || row.person_id !== c.p || row.status !== 'ready' || !row.sandbox_name) return deny;
  const user = await getUserById(c.p);
  if (!user || user.suspended_at) return deny;
  if (c.s) {
    const session = await getSessionRow(c.s);
    if (sessionState(user, c.s, session, now) !== 'ok') return deny;
  } else if (process.env.DEMO_MODE !== 'true' && sessionState(user, null, null, now) !== 'ok') {
    return deny;
  }
  if (c.ws !== c.p) {
    const team = await getWorkspace(c.ws);
    if (!team || !(await isActiveMember(team.id, c.p))) return deny;
  }
  return { ok: true, target: { sandboxName: row.sandbox_name, workspaceId: row.id } };
}
