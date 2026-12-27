/**
 * Crew: sesión, errores y límites de las rutas API. Server-only.
 */
import { NextResponse } from 'next/server';
import { ZodError, type z } from 'zod';
import { getCurrentUser, type SessionUser } from '../session';
import { userCanUseApp } from '../workspace';
import { rateLimit } from '../rate-limit';
import type { CrewActor } from './core';
import { CrewError } from './types';

const NO_STORE = { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex, nofollow' };

export function crewActorOf(user: SessionUser): CrewActor {
  const person = user.actingUser ?? user;
  return { ws: user.id, person: person.id, email: (person.email ?? '').toLowerCase(), name: person.name ?? person.email ?? '', admin: user.role === 'owner' || user.role === 'admin' };
}

export function cJson<T>(body: T, status = 200, headers?: Record<string, string>) {
  return NextResponse.json(body, { status, headers: { ...NO_STORE, ...(headers ?? {}) } });
}

export function cFail(err: unknown) {
  if (err instanceof CrewError) return cJson({ error: err.code }, err.status);
  if (err instanceof ZodError) return cJson({ error: 'invalid_input' }, 400);
  throw err;
}

/** Sesión con Crew en el workspace activo (guest nunca). */
export async function crewActor(): Promise<{ actor: CrewActor; user: SessionUser } | { res: NextResponse }> {
  const user = await getCurrentUser();
  if (!user || !userCanUseApp(user, 'crew') || user.role === 'guest') return { res: cJson({ error: 'unauthorized' }, 401) };
  return { actor: crewActorOf(user), user };
}

/** Corre el handler con el actor y traduce los errores conocidos. */
export async function withCrew(fn: (a: { actor: CrewActor; user: SessionUser }) => Promise<Response>): Promise<Response> {
  const a = await crewActor();
  if ('res' in a) return a.res;
  try {
    return await fn(a);
  } catch (err) {
    return cFail(err);
  }
}

export async function parseBody<S extends z.ZodTypeAny>(req: Request, schema: S, maxBytes = 32 * 1024): Promise<z.infer<S>> {
  const raw = await req.text().catch(() => '');
  if (raw.length > maxBytes) throw new CrewError('too_large', 413);
  let json: unknown = null;
  try {
    json = raw ? JSON.parse(raw) : null;
  } catch {
    throw new CrewError('invalid_input', 400);
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new CrewError('invalid_input', 400);
  return parsed.data;
}

/** Límite por persona: 429 con Retry-After si se pasa. */
export async function crewLimit(key: string, max: number, windowSec: number): Promise<NextResponse | null> {
  if (process.env.RATE_LIMIT_DISABLED === 'true') return null;
  const r = await rateLimit(`crew:${key}`, max, windowSec);
  if (r.ok) return null;
  return cJson({ error: 'rate_limited' }, 429, { 'retry-after': String(Math.max(1, Math.ceil((r.resetAt - Date.now()) / 1000))) });
}

export type Ctx = { params: Promise<{ id: string }> };
