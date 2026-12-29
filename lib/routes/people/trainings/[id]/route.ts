import { NextRequest } from 'next/server';
import { deleteTrainingType, updateTrainingType } from '@/lib/people-training';
import { pjson, readJson, withPeople } from '@/lib/people-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** Editar un curso (HR). */
export async function PATCH(req: NextRequest, { params }: Ctx) {
  return withPeople(async (ctx) => pjson({ type: await updateTrainingType(ctx, (await params).id, await readJson(req)) }));
}

/** Borrar un curso y sus registros (HR). */
export async function DELETE(_req: NextRequest, { params }: Ctx) {
  return withPeople(async (ctx) => {
    await deleteTrainingType(ctx, (await params).id);
    return pjson({ ok: true });
  });
}
