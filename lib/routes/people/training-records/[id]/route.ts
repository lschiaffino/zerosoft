import { NextRequest } from 'next/server';
import { deleteTrainingRecord } from '@/lib/people-training';
import { pjson, withPeople } from '@/lib/people-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** Borrar un registro (HR, o quien lo cargó sobre sí). */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  return withPeople(async (ctx) => {
    await deleteTrainingRecord(ctx, (await params).id);
    return pjson({ ok: true });
  });
}
