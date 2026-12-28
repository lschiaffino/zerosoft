import { createHmac } from 'crypto';
import { NextResponse } from 'next/server';
import { getDb } from './db';

/**
 * Rate limit de ventana fija guardado en la misma base (tabla rate_limits).
 * Compartido entre todas las instancias serverless, sin infraestructura extra
 * (sirve igual en self-host). Un UPSERT por request limitada.
 */

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  resetAt: number; // epoch ms
}

let lastCleanup = 0;

export async function rateLimit(key: string, limit: number, windowSec: number): Promise<RateLimitResult> {
  const now = Date.now();
  const windowMs = windowSec * 1000;
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const db = getDb();
  const row = (await db
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count, expires_at) VALUES (?, ?, 1, ?)
       ON CONFLICT (key, window_start) DO UPDATE SET count = count + 1
       RETURNING count`,
    )
    .get(key, windowStart, windowStart + windowMs)) as { count: number } | undefined;
  const count = Number(row?.count ?? 1);

  // Limpieza perezosa de ventanas vencidas (como mucho una vez por minuto por instancia).
  if (now - lastCleanup > 60_000) {
    lastCleanup = now;
    db.prepare('DELETE FROM rate_limits WHERE expires_at < ?').run(now).catch(() => {});
  }

  return { ok: count <= limit, remaining: Math.max(0, limit - count), resetAt: windowStart + windowMs };
}

/**
 * Devuelve un intento contado con `rateLimit` (el de la ventana de `counted`), para límites que solo deben contar los
 * fallidos: se cuenta antes (así varios pedidos en paralelo no pasan juntos) y, si salió bien, se resta.
 */
export async function refundRateLimit(key: string, windowSec: number, counted: RateLimitResult): Promise<void> {
  await getDb()
    .prepare('UPDATE rate_limits SET count = count - 1 WHERE key = ? AND window_start = ? AND count > 0')
    .run(key, counted.resetAt - windowSec * 1000);
}

/** Cuántas veces se contó la clave en la ventana actual (sin sumar). */
export async function peekCount(key: string, windowSec: number): Promise<number> {
  const windowMs = windowSec * 1000;
  const windowStart = Math.floor(Date.now() / windowMs) * windowMs;
  const row = (await getDb()
    .prepare('SELECT count FROM rate_limits WHERE key = ? AND window_start = ?')
    .get(key, windowStart)) as { count: number } | undefined;
  return Number(row?.count ?? 0);
}

/** ¿La clave ya pasó el límite en la ventana actual? Solo lee (no cuenta este intento). */
export async function isRateLimited(key: string, limit: number, windowSec: number): Promise<boolean> {
  const windowMs = windowSec * 1000;
  const windowStart = Math.floor(Date.now() / windowMs) * windowMs;
  const row = (await getDb()
    .prepare('SELECT count FROM rate_limits WHERE key = ? AND window_start = ?')
    .get(key, windowStart)) as { count: number } | undefined;
  return Number(row?.count ?? 0) >= limit;
}

/**
 * IP del cliente para limitar pedidos.
 *
 * - En Vercel: x-vercel-forwarded-for (lo escribe el edge; el cliente no lo controla).
 * - Fuera de Vercel (self-host detrás de un proxy): la entrada de
 *   x-forwarded-for que agregó el proxy inmediato, contando desde la derecha
 *   (TRUST_PROXY_HOPS, por defecto 1). Las de la izquierda las puede inventar
 *   el cliente; la de la derecha la puso nuestro proxy. Si no hay, x-real-ip.
 * - TRUST_PROXY=0: no se confía en ningún header (todo cae en 'unknown').
 * - Sin headers: 'unknown' (un solo cupo, como sin proxy).
 */
/** Lo que se guarda en una clave de límite: la IP nunca tal cual. */
export function hashedIp(ip: string): string {
  return createHmac('sha256', process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET || 'zs-rate').update(ip).digest('base64url').slice(0, 24);
}

export function clientIp(req: Request): string {
  if (process.env.TRUST_PROXY === '0') return 'unknown';
  const h = req.headers;
  if (process.env.VERCEL) {
    const v = h.get('x-vercel-forwarded-for') ?? h.get('x-forwarded-for') ?? '';
    return v.split(',')[0]?.trim() || h.get('x-real-ip') || 'unknown';
  }
  const list = (h.get('x-forwarded-for') ?? '')
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  if (list.length) {
    const hops = Math.max(1, Math.floor(Number(process.env.TRUST_PROXY_HOPS) || 1));
    return list[Math.max(0, list.length - hops)];
  }
  return h.get('x-real-ip')?.trim() || 'unknown';
}

/**
 * Limita por IP (y opcionalmente por un sufijo, p. ej. el slug). Devuelve una
 * respuesta 429 lista para retornar, o null si la request puede seguir.
 */
export async function limitByIp(
  req: Request,
  bucket: string,
  limit: number,
  windowSec: number,
  suffix = '',
): Promise<NextResponse | null> {
  if (process.env.RATE_LIMIT_DISABLED === 'true') return null;
  const key = `${bucket}:${clientIp(req)}${suffix ? `:${suffix}` : ''}`;
  const res = await rateLimit(key, limit, windowSec);
  if (res.ok) return null;
  return NextResponse.json(
    { error: 'rate_limited' },
    {
      status: 429,
      headers: { 'retry-after': String(Math.max(1, Math.ceil((res.resetAt - Date.now()) / 1000))) },
    },
  );
}

/**
 * Límite por IP en la memoria de la instancia, sin tocar la base. Para los webhooks firmados de WhatsApp (Inbox y
 * Lines): llegan decenas por minuto y una fila de rate_limits por cada uno era de lo que más escribía en Turso.
 * Lo que de verdad los protege es el secreto y la firma; esto solo frena a quien martilla una instancia. Cada
 * instancia cuenta lo suyo (más laxo que el de la base), así que no sirve para lo que ve una persona.
 */
const memoryWindows = new Map<string, { start: number; count: number }>();
const MEMORY_MAX_KEYS = 5_000;

export function memoryRateLimit(key: string, limit: number, windowSec: number, now = Date.now()): RateLimitResult {
  const windowMs = windowSec * 1000;
  const start = Math.floor(now / windowMs) * windowMs;
  let w = memoryWindows.get(key);
  if (!w || w.start !== start) {
    if (memoryWindows.size >= MEMORY_MAX_KEYS) {
      for (const [k, v] of memoryWindows) if (v.start + windowMs <= now) memoryWindows.delete(k);
      if (memoryWindows.size >= MEMORY_MAX_KEYS) memoryWindows.clear();
    }
    w = { start, count: 0 };
    memoryWindows.set(key, w);
  }
  w.count++;
  return { ok: w.count <= limit, remaining: Math.max(0, limit - w.count), resetAt: start + windowMs };
}

/** Como limitByIp, en memoria (ver memoryRateLimit): solo para webhooks que se validan con secreto y firma. */
export function limitWebhookByIp(req: Request, bucket: string, limit: number, windowSec: number): NextResponse | null {
  if (process.env.RATE_LIMIT_DISABLED === 'true') return null;
  const res = memoryRateLimit(`${bucket}:${clientIp(req)}`, limit, windowSec);
  if (res.ok) return null;
  return NextResponse.json(
    { error: 'rate_limited' },
    {
      status: 429,
      headers: { 'retry-after': String(Math.max(1, Math.ceil((res.resetAt - Date.now()) / 1000))) },
    },
  );
}
