import { NextRequest, NextResponse } from 'next/server';
import { requireApiUser, apiError } from '@/lib/api-auth';
import { apiFieldViewer } from '@/lib/crm-field-perms';
import { createCustomField } from '@/lib/crm';
import { getDb } from '@/lib/db';
import { customFieldCreateSchema } from '@/lib/crm-schema';
import { catchRef, CrmRefError, zodErrorCode } from '@/lib/crm-http';
import { apiProperties, customApiProperty, PROPERTY_OBJECTS, type PropertyObject } from '@/lib/crm-api-properties';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const isObject = (v: unknown): v is PropertyObject => (PROPERTY_OBJECTS as readonly unknown[]).includes(v);

/**
 * Definiciones de propiedades de contactos, empresas, deals o leads (como
 * /crm/v3/properties/<objeto> de HubSpot): las de fábrica y las propias que
 * la key ve, con tipo, opciones y si se pueden escribir.
 */
export async function GET(req: NextRequest) {
  const auth = await requireApiUser(req, 'crm:read');
  if ('res' in auth) return auth.res;
  const object = req.nextUrl.searchParams.get('object') ?? '';
  if (!isObject(object)) return apiError(400, 'invalid_object', 'object must be contacts, companies, deals or leads.');
  return NextResponse.json({ object, properties: await apiProperties(apiFieldViewer(auth), object) });
}

/**
 * Crea una propiedad propia, como Settings › Data: mismas reglas (valor único
 * solo para owners y admins). Las de cálculo y rollup se arman en la app.
 */
export async function POST(req: NextRequest) {
  const auth = await requireApiUser(req, 'crm:write');
  if ('res' in auth) return auth.res;

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const object = body?.object ?? body?.entity;
  if (!isObject(object)) return apiError(400, 'invalid_object', 'object must be contacts, companies, deals or leads.');
  const parsed = customFieldCreateSchema.safeParse({ ...body, entity: object, object: undefined });
  if (!parsed.success) return apiError(400, zodErrorCode(parsed.error), 'The request body is not valid.');
  const { calc, format: _format, currency: _currency, ...data } = parsed.data;
  if (calc !== undefined) return apiError(400, 'calc_not_supported', 'Calculated and rollup properties are created in Settings › Data.');
  if (data.isUnique && auth.role !== 'owner' && auth.role !== 'admin') {
    return apiError(403, 'forbidden', 'Only owners and admins can make a property unique.');
  }
  const taken = await getDb()
    .prepare('SELECT 1 FROM crm_custom_fields WHERE user_id = ? AND entity = ? AND name = ?')
    .get(auth.user.id, data.entity, data.name);
  if (taken) return apiError(409, 'property_exists', 'A property with that name already exists on this object.');
  const field = await catchRef(createCustomField(auth.user.id, data));
  if (field instanceof CrmRefError) return apiError(400, field.code, 'The property could not be created.');
  return NextResponse.json(customApiProperty({ ...field, access: 'edit' }), { status: 201 });
}
