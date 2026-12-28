import { NextRequest } from 'next/server';
import { duplicateJob, duplicateJobSchema } from '@/lib/hiring/core';
import { hFail, hiringActor, hJson, parseBody } from '@/lib/hiring/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** POST: copia el puesto como borrador nuevo (detalles, formulario, etapas y equipo; sin candidatos). */
export async function POST(req: NextRequest, { params }: Ctx) {
  const a = await hiringActor();
  if ('res' in a) return a.res;
  try {
    const input = await parseBody(req, duplicateJobSchema);
    return hJson(await duplicateJob(a.actor, (await params).id, input), 201);
  } catch (err) {
    return hFail(err);
  }
}
