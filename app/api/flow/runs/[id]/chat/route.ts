import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser } from '@/lib/session';
import { runChatAccess } from '@/lib/flow-run-access';
import { getRunChat, sendRunFollowUp } from '@/lib/flow-run-chat';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// El seguimiento espera la respuesta del agente (con sus herramientas).
export const maxDuration = 60;

// Errores como los de lib/flow-http ({ error: '<code>' }), sin cargar el motor de Flow en esta ruta.
const flowError = (status: number, error: string) => NextResponse.json({ error }, { status });
const unauthorized = () => flowError(401, 'unauthorized');
const notFound = () => flowError(404, 'not_found');

/**
 * Una corrida como chat con su agente (lib/flow-run-chat): GET lo que hizo,
 * paso a paso, y los mensajes de seguimiento; POST { text } le manda un
 * mensaje y devuelve el chat con la respuesta. Los datos los ve solo quien
 * capturó la corrida; escribir, además, solo quien puede correr el flow.
 */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const chat = await getRunChat(user.id, id, await runChatAccess(user));
  if (!chat) return notFound();
  return NextResponse.json({ chat });
}

const schema = z.object({
  text: z.string().trim().min(1).max(4000),
  locale: z.enum(['en', 'es', 'pt']).default('en'),
});

const STATUS: Record<string, number> = {
  not_found: 404,
  forbidden: 403,
  run_busy: 409,
  rate_limited: 429,
  ai_disabled: 503,
  ai_error: 502,
  agent_error: 502,
};

export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return flowError(400, 'invalid_body');
  const res = await sendRunFollowUp(user.id, id, parsed.data.text, await runChatAccess(user), parsed.data.locale);
  if (!res.ok) return flowError(STATUS[res.error] ?? 400, res.error);
  return NextResponse.json({ chat: res.chat });
}
