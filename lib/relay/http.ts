/**
 * Relay: sesión y respuestas de las rutas API. Server-only.
 */
import { NextResponse } from 'next/server';
import { getCurrentUser, type SessionUser } from '../session';
import { userCanUseApp } from '../workspace';
import { relayActorOf, type RelayActor } from './core';

export function rJson<T>(body: T, status = 200, headers?: Record<string, string>) {
  return NextResponse.json(body, { status, headers: { 'cache-control': 'private, no-store', ...(headers ?? {}) } });
}

/** Sesión con Relay en el workspace activo (guest nunca). */
export async function relayActor(): Promise<{ actor: RelayActor; user: SessionUser } | { res: NextResponse }> {
  const user = await getCurrentUser();
  const actor = user && userCanUseApp(user, 'relay') ? relayActorOf(user) : null;
  if (!user || !actor) return { res: rJson({ error: 'unauthorized' }, 401) };
  return { actor, user };
}
