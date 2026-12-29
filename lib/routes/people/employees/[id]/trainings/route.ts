import { NextRequest } from 'next/server';
import { employeeTraining, recordTraining } from '@/lib/people-training';
import { pjson, readJson, withPeople } from '@/lib/people-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** Capacitaciones de la persona: estado por curso e historial (HR, la persona y sus managers). */
export async function GET(_req: NextRequest, { params }: Ctx) {
  return withPeople(async (ctx) => pjson(await employeeTraining(ctx, (await params).id)));
}

/** Registrar un curso completado (HR, o la persona si el curso lo permite). */
export async function POST(req: NextRequest, { params }: Ctx) {
  return withPeople(async (ctx) => pjson({ record: await recordTraining(ctx, (await params).id, await readJson(req)) }, 201));
}
