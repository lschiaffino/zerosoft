import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { issueAccess, domainError } from '@/lib/track-triage-http';
import { replyToLinkedConversations } from '@/lib/chat-track';
import { CHAT_MESSAGE_MAX } from '@/lib/chat-schema';
import { invalidBody } from '@/lib/track-http';
import { limitWrites } from '@/lib/write-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const input = z.object({ body: z.string().trim().min(1).max(CHAT_MESSAGE_MAX) });

/** Responder a todos: { body } va como respuesta del equipo a cada conversación vinculada. */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const a = await issueAccess((await props.params).id);
  if (!a.ok) return a.res;
  const limited = await limitWrites('chat', a.actorId);
  if (limited) return limited;
  const parsed = input.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  try {
    const result = await replyToLinkedConversations({ issueId: a.issue.id, user: a.user, personId: a.actorId, body: parsed.data.body });
    return NextResponse.json(result);
  } catch (err) {
    return domainError(err);
  }
}
