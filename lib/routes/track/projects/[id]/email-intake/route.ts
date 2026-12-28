import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { inboundDomain } from '@/lib/chat-email';
import { recordAudit } from '@/lib/track-audit';
import {
  AUTO_TEXT_MAX,
  createIntakeAddress,
  IntakeError,
  listIntakeAddresses,
  MAX_INTAKE_ADDRESSES,
  TRACK_EMAIL_DAILY,
  updateIntakeAddress,
} from '@/lib/track-email-intake';
import { checkEmailDomain, EmailDomainError, emailDomainOf, emailDomainsAvailable, listWorkspaceDomains, setupEmailDomain } from '@/lib/track-email-domains';
import { invalidBody, notFound, trackError } from '@/lib/track-http';
import { projectWorkspaceId } from '@/lib/track-labels';
import { isTeamGuest } from '@/lib/track-team-roles';
import { projectAccess } from '@/lib/track-triage-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const id = z.string().trim().min(1).max(64);
const createSchema = z.object({ templateId: id.nullish() });
const autoText = z.string().max(AUTO_TEXT_MAX).nullable().optional();
const patchSchema = z
  .object({
    addressId: id,
    enabled: z.boolean().optional(),
    rotate: z.literal(true).optional(),
    templateId: id.nullable().optional(),
    /** La dirección propia del equipo que reenvía a esta (null o '' la quita). */
    customEmail: z.string().trim().max(254).nullable().optional(),
    /** Respuestas desde la dirección propia: `setup` da de alta su dominio (con los registros DNS), `check` mira el DNS. */
    replyDomain: z.enum(['setup', 'check']).optional(),
    /** Qué respuestas automáticas manda (al crear, completar y cancelar el issue). */
    autoReplies: z.object({ created: z.boolean().optional(), done: z.boolean().optional(), canceled: z.boolean().optional() }).strict().optional(),
    /** Texto propio de cada respuesta automática (null o vacío: el de siempre). */
    autoTexts: z
      .object({ created: autoText, done: autoText, canceled: autoText })
      .strict()
      .optional(),
  })
  .refine((b) => b.enabled !== undefined || b.rotate || b.templateId !== undefined || b.customEmail !== undefined || b.replyDomain !== undefined || b.autoReplies !== undefined || b.autoTexts !== undefined, {
    message: 'empty_patch',
  });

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
  if (err instanceof IntakeError || err instanceof EmailDomainError) return trackError(err.status, err.code);
  throw err;
}

/** Los dominios de las direcciones propias del team, con su estado de verificación para mandar las respuestas. */
async function domainsFor(a: Access, rows: Array<{ customEmail: string | null }>) {
  const ws = projectWorkspaceId(a.project);
  if (!ws) return [];
  return listWorkspaceDomains(ws, rows.map((r) => emailDomainOf(r.customEmail)).filter((d): d is string => Boolean(d)));
}

/** Direcciones de entrada por email del team (lib/track-email-intake.ts). */
export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const a = await access(props.params, false);
  if (a instanceof NextResponse) return a;
  const all = await listIntakeAddresses(a.project.id);
  // El código de confirmación de Gmail solo lo ve quien administra las direcciones.
  const rows = a.teamOwner ? all : all.map((r) => ({ ...r, gmailCode: null }));
  return NextResponse.json({
    available: inboundDomain() !== null,
    canManage: a.teamOwner,
    dailyLimit: TRACK_EMAIL_DAILY,
    maxAddresses: MAX_INTAKE_ADDRESSES,
    domainsAvailable: emailDomainsAvailable(),
    domains: await domainsFor(a, rows),
    rows,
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
  const { addressId, replyDomain, ...patch } = parsed.data;
  try {
    const row = await updateIntakeAddress(a.project, addressId, patch);
    if (!row) return notFound();
    let domain = null;
    if (replyDomain) {
      const ws = projectWorkspaceId(a.project);
      const name = emailDomainOf(row.customEmail);
      if (!ws || !name) return trackError(400, 'no_custom_email');
      domain = replyDomain === 'setup' ? await setupEmailDomain(ws, name, a.actorId) : await checkEmailDomain(ws, name);
      if (!domain) return notFound();
    }
    const change = replyDomain
      ? `domain_${replyDomain}`
      : patch.autoReplies !== undefined || patch.autoTexts !== undefined
        ? 'auto_replies'
        : patch.customEmail !== undefined
          ? 'custom_email'
          : patch.rotate
            ? 'rotated'
            : patch.templateId !== undefined
              ? 'template'
              : patch.enabled
                ? 'enabled'
                : 'disabled';
    await audit(a, change);
    return NextResponse.json({ ...row, ...(domain ? { domain } : {}) });
  } catch (err) {
    return intakeError(err);
  }
}
