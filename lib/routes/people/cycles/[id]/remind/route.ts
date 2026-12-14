import { remindCycle } from '@/lib/people-perf';
import { pjson, withPeople } from '@/lib/people-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** POST: HR recuerda a quienes tienen evaluaciones sin enviar en el ciclo (una vez por día). */
export async function POST(_req: Request, { params }: Ctx) {
  return withPeople(async (ctx) => pjson(await remindCycle(ctx, (await params).id)));
}
