import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin } from '@/lib/session';
import { deleteStage, updateStage } from '@/lib/crm';
import { stageUpdateSchema } from '@/lib/crm-schema';
import { crmError, invalidBody, notFound, unauthorized } from '@/lib/crm-http';
import { getDb } from '@/lib/db';
import { fieldAccessFor, sessionFieldViewer } from '@/lib/crm-field-perms';
import { PRIVATE_REQUIRED_KEY, redactStagesFor } from '@/lib/crm-stage-move';
import { parseRequiredFields } from '@/lib/crm-stage-rules';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  // Nombre, probabilidad, ganado/perdido, días para estancarse y propiedades obligatorias de la
  // etapa: configuración del pipeline, solo owners y admins (como en HubSpot).
  if (!isWorkspaceAdmin(user)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const body: unknown = await req.json().catch(() => null);
  const parsed = stageUpdateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);

  // Campos propios que la persona tiene ocultos: no los ve en la lista de obligatorios de la
  // etapa (sale PRIVATE_REQUIRED_KEY en su lugar) y lo que mande no los toca: se conservan.
  const { hidden } = await fieldAccessFor(sessionFieldViewer(user), 'deals');
  let data = parsed.data;
  if (data.requiredFields && hidden.size) {
    const row = (await getDb()
      .prepare(
        `SELECT s.required_fields FROM crm_stages s JOIN crm_pipelines p ON p.id = s.pipeline_id
         WHERE s.id = ? AND p.user_id = ?`,
      )
      .get(params.id, user.id)) as { required_fields: string | null } | undefined;
    if (!row) return notFound();
    const isHidden = (k: string) => k.startsWith('custom:') && hidden.has(k.slice(7));
    const kept = parseRequiredFields(row.required_fields).filter(isHidden);
    const sent = data.requiredFields.filter((k) => k !== PRIVATE_REQUIRED_KEY && !isHidden(k));
    data = { ...data, requiredFields: [...sent, ...kept] };
  }

  const stage = await updateStage(user.id, params.id, data);
  if (!stage) return notFound();
  return NextResponse.json(redactStagesFor([stage], hidden)[0]);
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  // Borrar configuración compartida del workspace: solo owner/admin.
  if (!isWorkspaceAdmin(user)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  const result = await deleteStage(user.id, params.id);
  if (!result.ok) {
    if (result.reason === 'not_empty') return crmError(409, 'stage_has_deals');
    return notFound();
  }
  return new NextResponse(null, { status: 204 });
}
