import { NextRequest, NextResponse } from 'next/server';
import { requireApiUser, apiError } from '@/lib/api-auth';
import { apiScope } from '@/lib/crm-visibility';
import { AppEventError, deleteAppEvent, getVisibleAppEvent } from '@/lib/crm-app-events';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Ctx = { params: Promise<{ id: string }> };

/** Un evento de app, si quien pide ve su registro. */
export async function GET(req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const auth = await requireApiUser(req, 'crm:read');
  if ('res' in auth) return auth.res;
  const ev = await getVisibleAppEvent(auth.user.id, id, await apiScope(auth));
  if (!ev) return apiError(404, 'not_found', 'Event not found.');
  return NextResponse.json(ev);
}

/** Borrar: el owner y los admins, o la persona que lo escribió con una key suya. */
export async function DELETE(req: NextRequest, props: Ctx) {
  const { id } = await props.params;
  const auth = await requireApiUser(req, 'crm:write');
  if ('res' in auth) return auth.res;
  try {
    await deleteAppEvent(auth.user.id, id, {
      personId: auth.personId,
      isAdmin: auth.role === 'owner' || auth.role === 'admin',
      scope: await apiScope(auth),
    });
  } catch (err) {
    if (err instanceof AppEventError) {
      return err.code === 'forbidden'
        ? apiError(403, 'forbidden', 'Only the workspace owner, an admin or the person who wrote the event can delete it.')
        : apiError(404, 'not_found', 'Event not found.');
    }
    throw err;
  }
  return new NextResponse(null, { status: 204 });
}
