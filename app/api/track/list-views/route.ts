import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId } from '@/lib/session';
import { createListView, deleteListView, isListKey, isShareableListKey, listListViews, updateListView, listAllListViews } from '@/lib/track-list-views';
import { ISSUE_SORTS } from '@/lib/track-views';
import { invalidBody, notFound, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Vistas guardadas de las listas de Track que no son de un team (Issues, My
 * issues, Issues de un project): personales o compartidas con el workspace.
 * Una sola ruta estática (no suma rutas dinámicas): el id va en el cuerpo
 * (PATCH) o en ?id= (DELETE). Solo quien creó una vista la edita o la borra.
 */
const viewType = z.enum(['list', 'board', 'calendar', 'gantt']);
const createSchema = z.object({
  key: z.string().refine(isListKey),
  name: z.string().trim().min(1).max(120),
  viewType: viewType.default('list'),
  filters: z.record(z.string(), z.unknown()).refine((f) => JSON.stringify(f).length <= 50_000, { message: 'too_large' }).default({}),
  sort: z.enum(ISSUE_SORTS).default('manual'),
  shared: z.boolean().optional(),
});
const updateSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(120).optional(),
  viewType: viewType.optional(),
  filters: z.record(z.string(), z.unknown()).refine((f) => JSON.stringify(f).length <= 50_000, { message: 'too_large' }).optional(),
  sort: z.enum(ISSUE_SORTS).optional(),
  shared: z.boolean().optional(),
});

async function who() {
  const user = await getCurrentUser();
  if (!user) return null;
  // scope: la clave de siempre de las vistas propias; workspace: con quién se comparten.
  return { me: realUserId(user), scope: user.team?.id ?? '', workspace: user.workspace?.id ?? user.team?.id ?? '' };
}

export async function GET(req: NextRequest) {
  const u = await who();
  if (!u) return unauthorized();
  if (req.nextUrl.searchParams.get('all') === '1') return NextResponse.json({ rows: await listAllListViews(u.me, u.scope) });
  const key = req.nextUrl.searchParams.get('key');
  if (!isListKey(key)) return NextResponse.json({ rows: [], shareable: false });
  return NextResponse.json({ rows: await listListViews(u.me, u.scope, key, u.workspace), shareable: isShareableListKey(key, u.workspace) });
}

export async function POST(req: NextRequest) {
  const u = await who();
  if (!u) return unauthorized();
  const parsed = createSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const { key, ...input } = parsed.data;
  return NextResponse.json(await createListView(u.me, u.scope, key, input, u.workspace), { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const u = await who();
  if (!u) return unauthorized();
  const parsed = updateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const { id, ...patch } = parsed.data;
  const view = await updateListView(id, u.me, patch, u.workspace);
  return view ? NextResponse.json(view) : notFound();
}

export async function DELETE(req: NextRequest) {
  const u = await who();
  if (!u) return unauthorized();
  const id = req.nextUrl.searchParams.get('id') ?? '';
  return (await deleteListView(id, u.me)) ? NextResponse.json({ ok: true }) : notFound();
}
