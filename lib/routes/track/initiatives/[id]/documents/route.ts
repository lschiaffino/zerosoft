import type { NextRequest } from 'next/server';
import { entityDocumentRoutes } from '@/lib/track-documents-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

/** Documentos (páginas de Docs) de la iniciativa (lib/track-documents). */
export async function GET(req: NextRequest, props: Props) {
  return entityDocumentRoutes('initiative').list(req, props);
}

/** { pageId } suma una página que ya existe; { title } crea una nueva. */
export async function POST(req: NextRequest, props: Props) {
  return entityDocumentRoutes('initiative').create(req, props);
}
