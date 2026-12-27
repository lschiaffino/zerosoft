import { remindChecklist } from '@/lib/people-onboarding';
import { pjson, withPeople } from '@/lib/people-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** POST: HR recuerda a quienes tienen tareas abiertas en la checklist (una vez por día). */
export async function POST(_req: Request, { params }: Ctx) {
  return withPeople(async (ctx) => pjson(await remindChecklist(ctx, (await params).id)));
}
