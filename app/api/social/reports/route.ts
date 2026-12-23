import { NextRequest, NextResponse } from 'next/server';
import { readBody, withSocial } from '@/lib/social-http';
import { createReport, deleteReport, eligibleRecipients, listReports, reportInputSchema, updateReport } from '@/lib/social-reports';
import { jsonError } from '@/lib/write-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Reportes por email que la persona ve, a quién puede mandarlos y quién es ella. */
export async function GET() {
  return withSocial(async ({ actor }) => {
    const [rows, eligible] = await Promise.all([listReports(actor), eligibleRecipients(actor)]);
    return NextResponse.json({ rows, eligible, self: actor.personId });
  });
}

/** Programa un reporte: semanal o mensual, a la hora elegida, a las personas elegidas. */
export async function POST(req: NextRequest) {
  return withSocial(
    async ({ actor }) => {
      const body = await readBody(req, reportInputSchema);
      if (!body) return jsonError(400, 'invalid_input');
      return NextResponse.json(await createReport(actor, body), { status: 201 });
    },
    { write: 'reports', limit: 60 },
  );
}

/** Cambia un reporte (?id=): quien lo creó o un admin. */
export async function PATCH(req: NextRequest) {
  return withSocial(
    async ({ actor }) => {
      const id = req.nextUrl.searchParams.get('id');
      const body = await readBody(req, reportInputSchema);
      if (!id || !body) return jsonError(400, 'invalid_input');
      return NextResponse.json(await updateReport(actor, id, body));
    },
    { write: 'reports', limit: 60 },
  );
}

/** Frena un reporte (?id=): quien lo creó o un admin. */
export async function DELETE(req: NextRequest) {
  return withSocial(
    async ({ actor }) => {
      const id = req.nextUrl.searchParams.get('id');
      if (!id) return jsonError(400, 'invalid_input');
      await deleteReport(actor, id);
      return NextResponse.json({ ok: true });
    },
    { write: 'reports', limit: 60 },
  );
}
