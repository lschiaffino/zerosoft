import type { NextRequest } from 'next/server';
import { entityDocumentRoutes } from '@/lib/track-documents-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string; pageId: string }> };

/** Saca el documento de la lista de la iniciativa (la página sigue en Docs). */
export async function DELETE(req: NextRequest, props: Props) {
  return entityDocumentRoutes('initiative').remove(req, props);
}
