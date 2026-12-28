import { NextResponse } from 'next/server';
import { apiError, requireApiUser } from '@/lib/api-auth';
import { deleteGroupTask, getGroupTask, updateGroupTask, type TaskPatch } from '@/lib/groups-tasks';
import { cleanPriority } from '@/lib/tasks-shared';
import { v1Error, v1Json, v1Viewer } from '@/lib/groups-v1';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** GET /api/v1/groups/tasks/:id */
export async function GET(req: Request, ctx: Ctx) {
  const auth = await requireApiUser(req, 'groups:read');
  if ('res' in auth) return auth.res;
  const task = await getGroupTask(auth.user.id, (await ctx.params).id, undefined, await v1Viewer(auth));
  if (!task) return apiError(404, 'not_found', 'Task not found.');
  return NextResponse.json({ data: task });
}

/** PATCH /api/v1/groups/tasks/:id { title?, notes?, dueAt?, ownerId?, done?, priority? } */
export async function PATCH(req: Request, ctx: Ctx) {
  const auth = await requireApiUser(req, 'groups:write');
  if ('res' in auth) return auth.res;
  const b = await v1Json(req);
  const patch: TaskPatch = {};
  if (typeof b.title === 'string') patch.title = b.title;
  if (typeof b.notes === 'string') patch.notes = b.notes;
  if (b.dueAt === null || typeof b.dueAt === 'string') patch.dueAt = (b.dueAt as string | null) || null;
  if (b.ownerId === null || typeof b.ownerId === 'string') patch.ownerId = (b.ownerId as string | null) || null;
  if (typeof b.done === 'boolean') patch.done = b.done;
  if (b.priority !== undefined) patch.priority = cleanPriority(b.priority);
  try {
    return NextResponse.json({ data: await updateGroupTask(auth.user.id, (await ctx.params).id, patch, undefined, await v1Viewer(auth)) });
  } catch (err) {
    return v1Error(err);
  }
}

/** DELETE /api/v1/groups/tasks/:id (solo tareas que salieron de un chat) */
export async function DELETE(req: Request, ctx: Ctx) {
  const auth = await requireApiUser(req, 'groups:write');
  if ('res' in auth) return auth.res;
  const ok = await deleteGroupTask(auth.user.id, (await ctx.params).id, await v1Viewer(auth));
  if (!ok) return apiError(404, 'not_found', 'Task not found.');
  return NextResponse.json({ data: { deleted: true } });
}
