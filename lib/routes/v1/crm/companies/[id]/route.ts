import { NextRequest, NextResponse } from 'next/server';
import { apiViewer, guardWrite } from '@/lib/crm-record-access';
import { apiFieldViewer, guardRecordCustomWrite, hiddenFieldsFor, redactRow } from '@/lib/crm-field-perms';
import { requireApiUser, apiError } from '@/lib/api-auth';
import { getCompany, updateCompany, deleteCompany } from '@/lib/crm';
import { companyUpdateSchema } from '@/lib/crm-schema';
import { catchRef, cleanRow, CrmRefError, refErrorMessage, zodErrorCode, apiGuardRecord } from '@/lib/crm-http';
import { apiScope, assertVisibleRefs } from '@/lib/crm-visibility';
import { maskPrivateRef, PRIVATE_REFS } from '@/lib/crm-record-scope';
import { auditRecordName, logCrmAuditApi, logRecordEditApi, recordBeforeEdit } from '@/lib/crm-audit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireApiUser(req, 'crm:read');
  if ('res' in auth) return auth.res;
  const scope = await apiScope(auth);
  const hidden = await apiGuardRecord(auth.user.id, 'company', params.id, scope);
  if (hidden) return hidden;

  const detail = await getCompany(auth.user.id, params.id);
  if (!detail) return apiError(404, 'not_found', 'Company not found.');
  // La madre que la key no ve no sale ni por id.
  const company = (await maskPrivateRef(auth.user.id, detail.company, [PRIVATE_REFS.parent()], scope))!;
  return NextResponse.json(cleanRow(redactRow(company, await hiddenFieldsFor(apiFieldViewer(auth), 'companies'))));
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireApiUser(req, 'crm:write');
  if ('res' in auth) return auth.res;
  const hidden = await apiGuardRecord(auth.user.id, 'company', params.id, await apiScope(auth));
  if (hidden) return hidden;
  // Lo ve pero no lo puede editar (CRM › Ajustes › Acceso): 403.
  const denied = await guardWrite(apiViewer(auth), 'edit', 'company', params.id, 'api');
  if (denied) return denied;

  const body: unknown = await req.json().catch(() => null);
  const parsed = companyUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return apiError(400, zodErrorCode(parsed.error), 'The request body is not valid.');
  }

  const fieldViewer = apiFieldViewer(auth);
  const fp = await guardRecordCustomWrite(fieldViewer, 'company', params.id, parsed.data.custom);
  if (!fp.ok) return apiError(403, 'field_readonly', 'A property in the body is read-only for this key.');
  // No se vincula un registro que la key no ve (mismo error que un id que no existe).
  const refsHidden = await catchRef(assertVisibleRefs(auth.user.id, parsed.data, await apiScope(auth)));
  if (refsHidden instanceof CrmRefError) return apiError(400, refsHidden.code, refErrorMessage(refsHidden.code));
  const before = await recordBeforeEdit(auth.user.id, 'company', params.id);
  const company = await catchRef(updateCompany(auth.user.id, params.id, { ...parsed.data, custom: fp.custom }, undefined, auth.user.email));
  if (company instanceof CrmRefError) return apiError(400, company.code, refErrorMessage(company.code));
  if (!company) return apiError(404, 'not_found', 'Company not found.');
  if (before) await logRecordEditApi(auth, 'company', before, company, Object.keys(parsed.data), req.headers);
  const shown = (await maskPrivateRef(auth.user.id, company, [PRIVATE_REFS.parent()], await apiScope(auth)))!;
  return NextResponse.json(cleanRow(redactRow(shown, await hiddenFieldsFor(fieldViewer, 'companies'))));
}

export async function DELETE(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const auth = await requireApiUser(req, 'crm:write');
  if ('res' in auth) return auth.res;
  const hidden = await apiGuardRecord(auth.user.id, 'company', params.id, await apiScope(auth));
  if (hidden) return hidden;
  // Lo ve pero no lo puede borrar (CRM › Ajustes › Acceso): 403.
  const denied = await guardWrite(apiViewer(auth), 'delete', 'company', params.id, 'api');
  if (denied) return denied;
  const name = await auditRecordName(auth.user.id, 'company', params.id);
  if (!(await deleteCompany(auth.user.id, params.id, auth.user.email))) return apiError(404, 'not_found', 'Company not found.');
  await logCrmAuditApi(auth, 'delete.record', { entity: 'companies', count: 1, target: name, headers: req.headers });
  return new NextResponse(null, { status: 204 });
}
