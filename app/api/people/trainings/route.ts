import { NextRequest } from 'next/server';
import { createTrainingType, listTrainingTypes, trainingReport } from '@/lib/people-training';
import { pjson, readJson, withPeople } from '@/lib/people-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Los cursos del workspace. Con ?report=1, lo pendiente y lo vencido de todos (HR). */
export async function GET(req: NextRequest) {
  return withPeople(async (ctx) => {
    if (req.nextUrl.searchParams.get('report') === '1') return pjson({ report: await trainingReport(ctx) });
    return pjson({ types: await listTrainingTypes(ctx.ws) });
  });
}

/** Nuevo curso (HR). */
export async function POST(req: NextRequest) {
  return withPeople(async (ctx) => pjson({ type: await createTrainingType(ctx, await readJson(req)) }, 201));
}
