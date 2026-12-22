import { NextRequest, NextResponse } from 'next/server';
import { apiViewer, guardWrite } from '@/lib/crm-record-access';
import { apiFieldViewer, guardRecordCustomWrite, hiddenFieldsFor, redactRow } from '@/lib/crm-field-perms';
import { requireApiUser, apiError } from '@/lib/api-auth';
import { getDeal, updateDeal, deleteDeal } from '@/lib/crm';
import { dealUpdateSchema } from '@/lib/crm-schema';
import { catchRef, cleanRow, CrmRefError, refErrorMessage, zodErrorCode, apiGuardRecord } from '@/lib/crm-http';
import { apiScope, assertVisibleRefs } from '@/lib/crm-visibility';
import { auditRecordName, logCrmAuditApi, logRecordEditApi, recordBeforeEdit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireApiUser(req, 'crm:read');
  if ('res' in auth) return auth.res;
  const hidden = await apiGuardRecord(auth.user.id, 'deal', params.id, await apiScope(auth));
  if (hidden) return hidden;

  const detail = await getDeal(auth.user.id, params.id);
  if (!detail) return apiError(404, 'not_found', 'Deal not found.');
  return NextResponse.json(cleanRow(redactRow(detail.deal, await hiddenFieldsFor(apiFieldViewer(auth), 'deals'))));
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireApiUser(req, 'crm:write');
  if ('res' in auth) return auth.res;
  const hidden = await apiGuardRecord(auth.user.id, 'deal', params.id, await apiScope(auth));
  if (hidden) return hidden;
  // Lo ve pero no lo puede editar (CRM › Ajustes › Acceso): 403.
  const denied = await guardWrite(apiViewer(auth), 'edit', 'deal', params.id, 'api');
  if (denied) return denied;

  const body: unknown = await req.json().catch(() => null);
  const parsed = dealUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, zodErrorCode(parsed.error), 'The request body is not valid.');
  }

  const fieldViewer = apiFieldViewer(auth);
  const fp = await guardRecordCustomWrite(fieldViewer, 'deal', params.id, parsed.data.custom);
  if (!fp.ok) return apiError(403, 'field_readonly', 'A property in the body is read-only for this key.');
  // No se vincula un registro que la key no ve (mismo error que un id que no existe).
  const refsHidden = await catchRef(assertVisibleRefs(auth.user.id, parsed.data, await apiScope(auth)));
  if (refsHidden instanceof CrmRefError) return apiError(400, refsHidden.code, refErrorMessage(refsHidden.code));
  const before = await recordBeforeEdit(auth.user.id, 'deal', params.id);
  const deal = await catchRef(updateDeal(auth.user.id, params.id, { ...parsed.data, custom: fp.custom }, auth.user.email));
  if (deal instanceof CrmRefError) return apiError(400, deal.code, refErrorMessage(deal.code));
  if (!deal) return apiError(404, 'not_found', 'Deal not found.');
  if (before) await logRecordEditApi(auth, 'deal', before, deal, Object.keys(parsed.data), req.headers);
  return NextResponse.json(cleanRow(redactRow(deal, await hiddenFieldsFor(fieldViewer, 'deals'))));
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireApiUser(req, 'crm:write');
  if ('res' in auth) return auth.res;
  const hidden = await apiGuardRecord(auth.user.id, 'deal', params.id, await apiScope(auth));
  if (hidden) return hidden;
  // Lo ve pero no lo puede borrar (CRM › Ajustes › Acceso): 403.
  const denied = await guardWrite(apiViewer(auth), 'delete', 'deal', params.id, 'api');
  if (denied) return denied;
  const name = await auditRecordName(auth.user.id, 'deal', params.id);
  if (!(await deleteDeal(auth.user.id, params.id, auth.user.email))) return apiError(404, 'not_found', 'Deal not found.');
  await logCrmAuditApi(auth, 'delete.record', { entity: 'deals', count: 1, target: name, headers: req.headers });
  return new NextResponse(null, { status: 204 });
}
