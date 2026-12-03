import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { inboundDomain } from '@/lib/chat-email';
import { recordAudit } from '@/lib/track-audit';
import {
  createIntakeAddress,
  IntakeError,
  listIntakeAddresses,
  MAX_INTAKE_ADDRESSES,
  TRACK_EMAIL_DAILY,
  updateIntakeAddress,
} from '@/lib/track-email-intake';
import { invalidBody, notFound, trackError } from '@/lib/track-http';
import { projectWorkspaceId } from '@/lib/track-labels';
import { isTeamGuest } from '@/lib/track-team-roles';
import { projectAccess } from '@/lib/track-triage-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const id = z.string().trim().min(1).max(64);
const createSchema = z.object({ templateId: id.nullish() });
const patchSchema = z
  .object({
    addressId: id,
    enabled: z.boolean().optional(),
    rotate: z.literal(true).optional(),
    templateId: id.nullable().optional(),
  })
  .refine((b) => b.enabled !== undefined || b.rotate || b.templateId !== undefined, { message: 'empty_patch' });

type Access = Extract<Awaited<ReturnType<typeof projectAccess>>, { ok: true }>;

/** Quien ve el team (sin invitados) ve y copia las direcciones; las cambian los dueños del team y los admins. */
async function access(params: Promise<{ id: string }>, manage: boolean): Promise<Access | NextResponse> {
  const a = await projectAccess((await params).id);
  if (!a.ok) return a.res;
  if (await isTeamGuest(a.project, a.actorId)) return trackError(403, 'forbidden');
  if (manage && !a.teamOwner) return trackError(403, 'forbidden');
  return a;
}

function audit(a: Access, change: string): Promise<void> {
  return recordAudit({
    workspaceId: projectWorkspaceId(a.project) ?? a.user.id,
    actorId: a.actorId,
    action: 'project.updated',
    entityType: 'project',
    entityId: a.project.id,
    entityLabel: a.project.name,
    projectId: a.project.id,
    data: { emailIntake: change },
  });
}

function intakeError(err: unknown): NextResponse {
  if (err instanceof IntakeError) return trackError(err.status, err.code);
  throw err;
}

/** Direcciones de entrada por email del team (lib/track-email-intake.ts). */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const a = await access(props.params, false);
  if (a instanceof NextResponse) return a;
  return NextResponse.json({
    available: inboundDomain() !== null,
    canManage: a.teamOwner,
    dailyLimit: TRACK_EMAIL_DAILY,
    maxAddresses: MAX_INTAKE_ADDRESSES,
    rows: await listIntakeAddresses(a.project.id),
  });
}

/** Crea una dirección (del team, o de una plantilla del team con `templateId`). */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const a = await access(props.params, true);
  if (a instanceof NextResponse) return a;
  const parsed = createSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return invalidBody(parsed.error);
  if (!inboundDomain()) return trackError(409, 'unavailable');
  try {
    const row = await createIntakeAddress(a.project, a.actorId, parsed.data.templateId ?? null);
    await audit(a, 'created');
    return NextResponse.json(row, { status: 201 });
  } catch (err) {
    return intakeError(err);
  }
}

/** Prende o apaga, rota el token (la dirección vieja deja de valer) o cambia la plantilla. */
export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const a = await access(props.params, true);
  if (a instanceof NextResponse) return a;
  const parsed = patchSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const { addressId, ...patch } = parsed.data;
  try {
    const row = await updateIntakeAddress(a.project, addressId, patch);
    if (!row) return notFound();
    const change = patch.rotate ? 'rotated' : patch.templateId !== undefined ? 'template' : patch.enabled ? 'enabled' : 'disabled';
    await audit(a, change);
    return NextResponse.json(row);
  } catch (err) {
    return intakeError(err);
  }
}
