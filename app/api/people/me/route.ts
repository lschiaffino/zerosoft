import { getEmployee, PeopleError, setShareBirthday, syncMembers } from '@/lib/people';
import { pjson, readJson, withPeople } from '@/lib/people-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** GET /api/people/me: rol en People y la ficha propia. */
export async function GET() {
  return withPeople(async (ctx) =>
    pjson({
      hr: ctx.viewer.hr,
      employeeId: ctx.viewer.employeeId,
      reports: [...ctx.viewer.reports],
      employee: ctx.viewer.employeeId ? await getEmployee(ctx, ctx.viewer.employeeId, { audit: false }) : null,
    }),
  );
}

/** POST /api/people/me: da de alta las fichas que faltan (miembros de antes de People). Idempotente. */
export async function POST() {
  return withPeople(async (ctx) => {
    await syncMembers(ctx.ws);
    return pjson({ ok: true });
  });
}

/** PATCH /api/people/me { shareBirthday }: la persona decide si su cumpleaños se ve en el panel Lo que viene y en su ficha. */
export async function PATCH(req: Request) {
  return withPeople(async (ctx) => {
    const body = await readJson(req);
    if (typeof body.shareBirthday !== 'boolean') throw new PeopleError('invalid_action');
    return pjson({ shareBirthday: await setShareBirthday(ctx, body.shareBirthday) });
  });
}
