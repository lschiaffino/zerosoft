import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew, type Ctx } from '@/lib/crew/http';
import { crewFake, setWorkspacePreview, workspacePreview } from '@/lib/crew/runner';
import { workspaceForTerminal, type WorkspaceRow } from '@/lib/crew/workspaces';
import { enterToken } from '@/lib/crew/preview-auth';
import { previewHostConfig, previewOrigin, previewSameSite } from '@/lib/crew/preview-host';
import { CrewError, PREVIEW_PORTS, type WorkspacePreview } from '@/lib/crew/types';
import type { CrewActor } from '@/lib/crew/core';
import type { SessionUser } from '@/lib/session';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Un workspace ajeno (o que no existe) responde 403, sin decir cuál de las dos. */
async function ownRow(actor: CrewActor, id: string): Promise<WorkspaceRow> {
  try {
    return await workspaceForTerminal(actor, id);
  } catch (err) {
    if (err instanceof CrewError && err.status === 404) throw new CrewError('forbidden', 403);
    throw err;
  }
}

/** La vista previa con un pase de entrada nuevo (un minuto, una vez) al proxy privado. */
function withEntry(actor: CrewActor, user: SessionUser, row: WorkspaceRow, p: { port: number } | null): WorkspacePreview | null {
  if (!p) return null;
  const origin = previewOrigin(row.id);
  if (!origin) return { port: p.port, url: '', sameSite: true };
  const t = enterToken({ w: row.id, ws: actor.ws, p: actor.person, s: user.sid ?? '' });
  let sameSite = true;
  try {
    sameSite = previewSameSite(new URL(process.env.NEXTAUTH_URL ?? '').host);
  } catch {
    // Sin NEXTAUTH_URL: el modo más cerrado.
  }
  return { port: p.port, url: `${origin}/__zs_preview/enter?t=${encodeURIComponent(t)}`, sameSite };
}

/**
 * GET: el puerto que muestra la vista previa y un pase nuevo para cargarla, o `preview: null`. `configured: false`
 * si el servidor no tiene host de vista previa (no se puede prender). Solo la dueña; cualquier otro, 403.
 */
export async function GET(_req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor, user }) => {
    const { id } = await ctx.params;
    const row = await ownRow(actor, id);
    const p = await workspacePreview(row.sandbox_name);
    return cJson({ preview: withEntry(actor, user, row, p), configured: previewHostConfig() !== null });
  });
}

const schema = z.object({ port: z.number().int().min(PREVIEW_PORTS.min).max(PREVIEW_PORTS.max).nullable() });

/**
 * PUT { port }: muestra ese puerto de la VM en la vista previa (reemplaza al anterior); `null` la apaga. Lo que se
 * publica es el portero de la VM, que solo deja pasar al proxy de zerosoft (nunca un link público). No escribe en la base.
 */
export async function PUT(req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor, user }) => {
    const limited = crewFake() ? null : await crewLimit(`ws-preview:${actor.person}`, 60, 3600);
    if (limited) return limited;
    const { id } = await ctx.params;
    const { port } = await parseBody(req, schema);
    const row = await ownRow(actor, id);
    if (port !== null && !previewHostConfig()) throw new CrewError('preview_not_configured', 503);
    const p = await setWorkspacePreview(row.sandbox_name, port);
    return cJson({ preview: withEntry(actor, user, row, p), configured: previewHostConfig() !== null });
  });
}
