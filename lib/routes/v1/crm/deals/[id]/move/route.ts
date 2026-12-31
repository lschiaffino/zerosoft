import { NextRequest, NextResponse } from 'next/server';
import { apiViewer, guardWrite } from '@/lib/crm-record-access';
import { requireApiUser, apiError } from '@/lib/api-auth';
import { getDb, type CrmStageRow } from '@/lib/db';
import { getDeal } from '@/lib/crm';
import { moveDealWithFields, splitMissingForViewer } from '@/lib/crm-stage-move';
import { CrmRefError } from '@/lib/crm-refs';
import { dealMoveSchema } from '@/lib/crm-schema';
import { cleanRow, zodErrorCode, apiGuardRecord } from '@/lib/crm-http';
import { apiScope } from '@/lib/crm-visibility';
import { apiFieldViewer, fieldAccessFor, guardRecordCustomWrite, hiddenFieldsFor, redactRow } from '@/lib/crm-field-perms';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Mover un deal a otra etapa de su pipeline (ganado/perdido incluidos). */
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireApiUser(req, 'crm:write');
  if ('res' in auth) return auth.res;
  const hidden = await apiGuardRecord(auth.user.id, 'deal', params.id, await apiScope(auth));
  if (hidden) return hidden;
  // Lo ve pero no lo puede editar (CRM › Ajustes › Acceso): 403.
  const denied = await guardWrite(apiViewer(auth), 'edit', 'deal', params.id, 'api');
  if (denied) return denied;

  const body: unknown = await req.json().catch(() => null);
  const parsed = dealMoveSchema.safeParse(body);
  if (!parsed.success) return apiError(400, zodErrorCode(parsed.error), 'The request body is not valid.');
  const { stageId, lostReason } = parsed.data;
  // Permisos por campo de la persona de la key: los mismos que en el PATCH.
  const fieldViewer = apiFieldViewer(auth);
  let fields = parsed.data.fields;
  if (fields?.custom) {
    const fp = await guardRecordCustomWrite(fieldViewer, 'deal', params.id, fields.custom);
    if (!fp.ok) return apiError(403, 'field_readonly', 'A property in the body is read-only for this key.');
    fields = { ...fields, custom: fp.custom };
  }

  const detail = await getDeal(auth.user.id, params.id);
  if (!detail) return apiError(404, 'not_found', 'Deal not found.');
  const stage = (await getDb()
    .prepare('SELECT * FROM crm_stages WHERE id = ? AND pipeline_id = ?')
    .get(stageId, detail.deal.pipeline_id)) as CrmStageRow | undefined;
  if (!stage) return apiError(400, 'invalid_stage', "That stage doesn't belong to the deal's pipeline.");
  if (stage.is_lost && lostReason === undefined && !detail.deal.lost_reason) {
    return apiError(400, 'missing_lost_reason', 'Moving a deal to a lost stage needs lostReason.');
  }
  let result;
  try {
    result = await moveDealWithFields(auth.user.id, params.id, { stageId, lostReason, fields, undo: parsed.data.undo }, auth.user.email, auth.personId);
  } catch (err) {
    if (err instanceof CrmRefError) return apiError(400, err.code, 'A referenced record is not valid.');
    throw err;
  }
  if (!result.ok) {
    if (result.reason === 'missing_required') {
      // Sin nombrar propiedades que la key tiene ocultas; las que no puede completar las completa un admin.
      const { restricted } = await fieldAccessFor(fieldViewer, 'deals');
      const { fillable: missing, adminRequired } = splitMissingForViewer(result.missing, restricted);
      const base = missing.length
        ? `The stage "${stage.name}" requires these properties: ${missing.join(', ')}. Send them in "fields" or set them first.`
        : `The stage "${stage.name}" requires properties.`;
      return NextResponse.json(
        {
          error: {
            code: 'missing_required',
            message: adminRequired ? `${base} A required property must be filled in by an admin.` : base,
            missing,
            adminRequired,
          },
        },
        { status: 422 },
      );
    }
    if (result.reason === 'approval_required') {
      return NextResponse.json(
        {
          error: {
            code: 'approval_required',
            message: `Moving a deal to "${stage.name}" needs approval. Request it in the app; the deal moves once an approver accepts.`,
            approvers: result.approverIds,
            pendingApprovalId: result.pendingId,
          },
        },
        { status: 409 },
      );
    }
    return result.reason === 'not_found'
      ? apiError(404, 'not_found', 'Deal not found.')
      : apiError(400, 'invalid_stage', "That stage doesn't belong to the deal's pipeline.");
  }
  return NextResponse.json(cleanRow(redactRow(result.deal, await hiddenFieldsFor(fieldViewer, 'deals'))));
}
