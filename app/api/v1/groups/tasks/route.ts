import { NextResponse } from 'next/server';
import { apiError, requireApiUser } from '@/lib/api-auth';
import { createGroupTask, listGroupTasks } from '@/lib/groups-tasks';
import { cleanPriority } from '@/lib/tasks-shared';
import { v1Chat, v1Error, v1Json, v1Viewer } from '@/lib/groups-v1';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/v1/groups/tasks?status=open|done|all&chat=&owner=me|<personId>&q= */
export async function GET(req: Request) {
  const auth = await requireApiUser(req, 'groups:read');
  if ('res' in auth) return auth.res;
  const p = new URL(req.url).searchParams;
  const status = p.get('status');
  const tasks = await listGroupTasks(auth.user.id, auth.personId, {
    chatId: p.get('chat') || undefined,
    status: status === 'done' || status === 'all' ? status : 'open',
    ownerId: p.get('owner') || undefined,
    q: p.get('q') || undefined,
    viewer: await v1Viewer(auth),
  });
  return NextResponse.json({ data: tasks });
}

/** POST /api/v1/groups/tasks { chatId, title, messageId?, notes?, dueAt?, ownerId?, priority?, unlessReply? } */
export async function POST(req: Request) {
  const auth = await requireApiUser(req, 'groups:write');
  if ('res' in auth) return auth.res;
  const b = await v1Json(req);
  if (typeof b.chatId !== 'string') return apiError(400, 'invalid_input', 'chatId is required.');
  const g = await v1Chat(auth, b.chatId);
  if ('res' in g) return g.res;
  const text = (v: unknown) => (typeof v === 'string' ? v : undefined);
  try {
    const task = await createGroupTask(
      auth.user.id,
      auth.personId,
      {
        chatId: b.chatId,
        messageId: text(b.messageId) || null,
        title: text(b.title),
        notes: text(b.notes),
        dueAt: text(b.dueAt) || null,
        ownerId: text(b.ownerId) || null,
        priority: cleanPriority(b.priority),
        unlessReply: b.unlessReply === true,
      },
      new Date(),
      g.viewer,
    );
    return NextResponse.json({ data: task }, { status: 201 });
  } catch (err) {
    return v1Error(err);
  }
}
