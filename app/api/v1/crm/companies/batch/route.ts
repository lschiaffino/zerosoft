import { NextRequest } from 'next/server';
import { requireApiUser } from '@/lib/api-auth';
import { handleBatch } from '@/lib/crm-api-batch';
import * as collection from '@/app/api/v1/crm/companies/route';
import * as record from '@/lib/routes/v1/crm/companies/[id]/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Crea, lee, edita o borra hasta 100 registros en una llamada (lib/crm-api-batch.ts). */
export async function POST(req: NextRequest) {
  const auth = await requireApiUser(req, 'crm:read');
  if ('res' in auth) return auth.res;
  return handleBatch(req, auth, { path: 'companies', entity: 'companies', create: collection.POST, read: record.GET, update: record.PATCH, delete: record.DELETE });
}
