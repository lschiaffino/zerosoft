import type { NextRequest } from 'next/server';
import { handlePreviewRequest } from '@/lib/crew/preview-proxy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// El WebSocket del HMR del dev server vive mientras la vista previa está abierta.
export const maxDuration = 800;

/**
 * El host de la vista previa privada de Crew (CREW_PREVIEW_HOST), entero: next.config.mjs reescribe cada camino de
 * ese host acá. En cualquier otro host responde 404. La sesión de zerosoft.ai no llega a este host: el acceso es la
 * cookie propia de la vista previa (lib/crew/preview-proxy.ts, lib/crew/preview-auth.ts).
 */
const handle = (req: NextRequest) => handlePreviewRequest(req);

export const GET = handle;
export const HEAD = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const OPTIONS = handle;
