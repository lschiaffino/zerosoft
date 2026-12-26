import { NextRequest, NextResponse } from 'next/server';
import { closeRepliedTasks, createGroupTask, crmTaskScope, listGroupTasks } from '@/lib/groups-tasks';
import { cleanPriority } from '@/lib/tasks-shared';
import { chatGuard, groupsSession, handleGroupsError, readJson, sessionViewer, str } from '@/lib/groups-http';
import { requestLocale } from '@/lib/request-locale';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Tareas de los chats (?chat=, ?status=open|done|all, ?owner=me|<id>, ?q=). */
export async function GET(req: NextRequest) {
  const s = await groupsSession();
  if (s instanceof NextResponse) return s;
  const p = req.nextUrl.searchParams;
  const status = p.get('status');
  const chat = p.get('chat');
  // Las tareas del CRM del contacto del chat solo se suman si la persona ve ese chat.
  const crm = chat && !((await chatGuard(s, chat)) instanceof NextResponse) ? await crmTaskScope(s.user) : false;
  // "Recordame si no responde": las que ya respondieron se ven hechas, sin esperar al cron.
  await closeRepliedTasks({ ws: s.ws, chatId: chat || undefined }).catch(() => 0);
  return NextResponse.json({
    tasks: await listGroupTasks(s.ws, s.me, {
      chatId: p.get('chat') || undefined,
      status: status === 'done' || status === 'all' ? status : 'open',
      ownerId: p.get('owner') || undefined,
      q: p.get('q') ?? undefined,
      crm,
      viewer: await sessionViewer(s),
    }),
  });
}

/** { chatId, messageId?, title, notes?, dueAt?, ownerId?, priority?, timezone?, unlessReply? }: la tarea queda también en CRM › Tareas. */
export async function POST(req: NextRequest) {
  const s = await groupsSession({ write: true });
  if (s instanceof NextResponse) return s;
  const b = await readJson(req);
  try {
    const task = await createGroupTask(s.ws, s.me, {
      chatId: str(b.chatId, 100) ?? '',
      messageId: str(b.messageId, 100) || null,
      title: str(b.title, 200),
      notes: str(b.notes, 4000),
      dueAt: str(b.dueAt, 40) || null,
      ownerId: str(b.ownerId, 100) || null,
      priority: cleanPriority(b.priority),
      unlessReply: b.unlessReply === true,
      timezone: str(b.timezone, 60) ?? req.cookies.get('tz')?.value,
      locale: requestLocale(req.cookies.get('NEXT_LOCALE')?.value, req.headers.get('accept-language')),
    }, new Date(), await sessionViewer(s));
    return NextResponse.json(task, { status: 201 });
  } catch (err) {
    return handleGroupsError(err);
  }
}
