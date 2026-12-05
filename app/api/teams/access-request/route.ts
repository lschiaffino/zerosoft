import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { isProductKey } from '@/lib/products';
import { rateLimit } from '@/lib/rate-limit';
import { getMemberRole } from '@/lib/teams';
import { canManage, isResponse, teamsCtx, teamsError } from '@/lib/teams-http';
import { canUseApp, userCanUseApp } from '@/lib/workspace';
import { askForApp, notifyAppsDenied, pendingRequests, resolveRequests } from '@/lib/workspace-access-request';
import { peopleAppsOf } from '@/lib/capabilities';
import { audit } from '@/lib/workspace-admin';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const askSchema = z.object({ app: z.string().max(20) });

/**
 * POST { app }: pedirle a quien puede resolverlo acceso a una app que no tengo
 * (pantalla "no tenés acceso"). Mientras el pedido siga sin responder, repetirlo
 * dentro de las 24 horas no vuelve a avisar.
 */
export async function POST(req: NextRequest) {
  const ctx = await teamsCtx();
  if (isResponse(ctx)) return ctx;
  const parsed = askSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || !isProductKey(parsed.data.app)) return teamsError('invalid_input');
  const app = parsed.data.app;
  // En tu propio workspace, o si ya la tenés, no hay nada que pedir.
  if (!ctx.user.actingUser || userCanUseApp(ctx.user, app)) return teamsError('already_has_access', 409);
  // Si el workspace la apagó o no la abrió para esta persona, un admin no puede arreglarlo desde Miembros: no hay nada que pedir.
  if (ctx.user.blockedApps?.includes(app)) return teamsError('app_disabled', 409);
  const burst = await rateLimit(`teams:access-request:${ctx.realId}`, 20, 3600);
  if (!burst.ok) return teamsError('rate_limited', 429);
  const { already } = await askForApp(ctx.team, { id: ctx.realId, name: ctx.real.name, email: ctx.real.email, role: ctx.role }, app);
  return NextResponse.json(already ? { ok: true, already: true } : { ok: true });
}

const denySchema = z.object({
  personId: z.string().min(1).max(128),
  /** El workspace que la pantalla cree estar editando. */
  workspaceId: z.string().max(128),
});

/**
 * DELETE { personId, workspaceId }: rechazar lo pendiente de esa persona. Se le
 * avisa, los avisos de los demás se cierran y puede volver a pedirlo. Un admin
 * solo responde por apps que tiene; un member que gestiona una app, solo por esa
 * app y solo pedidos de otros members.
 */
export async function DELETE(req: NextRequest) {
  const ctx = await teamsCtx('member');
  if (isResponse(ctx)) return ctx;
  const parsed = denySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return teamsError('invalid_input');
  const { personId, workspaceId } = parsed.data;
  if (workspaceId !== ctx.team.id) return teamsError('wrong_workspace', 409);
  const target = await getMemberRole(ctx.team.id, personId);
  if (!target) return teamsError('not_found', 404);
  // Un member que gestiona una app (`<app>.people`) responde solo por esa app y solo pedidos de otros members.
  const delegated = ctx.role === 'member';
  const peopleApps = delegated ? peopleAppsOf(ctx.user) : [];
  if (delegated ? !peopleApps.length || target !== 'member' || personId === ctx.realId : !canManage(ctx.role, target)) return teamsError('forbidden', 403);
  const mine = ((await pendingRequests(ctx.team.id)).get(personId) ?? []).filter((a) =>
    delegated ? peopleApps.includes(a) : canUseApp({ role: ctx.role, apps: ctx.user.apps ?? '*' }, a),
  );
  if (!mine.length) return teamsError('not_found', 404);
  const denied = await resolveRequests(ctx.team.id, personId, mine, 'denied', ctx.realId);
  if (delegated && denied.length) {
    const { getDb } = await import('@/lib/db');
    const who = (await getDb().prepare('SELECT name, email FROM users WHERE id = ?').get(personId)) as { name: string | null; email: string } | undefined;
    await audit({ teamId: ctx.team.id, actorId: ctx.realId, targetId: personId, targetLabel: who ? who.name || who.email : '', action: 'request.deny', after: { apps: denied, via: 'capability' } });
  }
  await notifyAppsDenied(ctx.team, personId, ctx.real, denied).catch(() => undefined);
  return NextResponse.json({ ok: true, denied });
}
