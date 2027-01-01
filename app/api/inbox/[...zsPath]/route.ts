// Generado por scripts/consolidate-routes.mjs: no editar a mano.
// Agrupa rutas dinámicas en un solo catch-all para no pasar el límite de
// rutas de Vercel. Los handlers viven en lib/routes/ (ver docs/routes-budget.md).
import { createDispatcher } from '@/lib/routes/dispatch';
import * as m0 from '@/lib/routes/inbox/avatar/[id]/route';
import * as m1 from '@/lib/routes/inbox/folders/[id]/route';
import * as m2 from '@/lib/routes/inbox/media/[id]/route';
import * as m3 from '@/lib/routes/inbox/messages/[id]/route';
import * as m4 from '@/lib/routes/inbox/scheduled/[id]/route';
import * as m5 from '@/lib/routes/inbox/snippets/[id]/route';
import * as m6 from '@/lib/routes/inbox/threads/[id]/route';
import * as m7 from '@/lib/routes/inbox/threads/[id]/messages/route';
import * as m8 from '@/lib/routes/inbox/threads/[id]/wa/route';
import * as m9 from '@/lib/routes/inbox/scheduled/[id]/media/route';
import * as m10 from '@/lib/routes/inbox/o/[file]/route';
import * as m11 from '@/lib/routes/inbox/snippets/[id]/media/route';
import * as m12 from '@/lib/routes/inbox/threads/[id]/track/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const d = createDispatcher('zsPath', [
  { pattern: 'avatar/[id]', mod: m0 }, // lib/routes/inbox/avatar/[id]
  { pattern: 'folders/[id]', mod: m1 }, // lib/routes/inbox/folders/[id]
  { pattern: 'media/[id]', mod: m2 }, // lib/routes/inbox/media/[id]
  { pattern: 'messages/[id]', mod: m3 }, // lib/routes/inbox/messages/[id]
  { pattern: 'scheduled/[id]', mod: m4 }, // lib/routes/inbox/scheduled/[id]
  { pattern: 'snippets/[id]', mod: m5 }, // lib/routes/inbox/snippets/[id]
  { pattern: 'threads/[id]', mod: m6 }, // lib/routes/inbox/threads/[id]
  { pattern: 'threads/[id]/messages', mod: m7 }, // lib/routes/inbox/threads/[id]/messages
  { pattern: 'threads/[id]/wa', mod: m8 }, // lib/routes/inbox/threads/[id]/wa
  { pattern: 'scheduled/[id]/media', mod: m9 }, // lib/routes/inbox/scheduled/[id]/media
  { pattern: 'o/[file]', mod: m10 }, // lib/routes/inbox/o/[file]
  { pattern: 'snippets/[id]/media', mod: m11 }, // lib/routes/inbox/snippets/[id]/media
  { pattern: 'threads/[id]/track', mod: m12 }, // lib/routes/inbox/threads/[id]/track
]);

export const GET = d.GET;
export const HEAD = d.HEAD;
export const OPTIONS = d.OPTIONS;
export const POST = d.POST;
export const PUT = d.PUT;
export const DELETE = d.DELETE;
export const PATCH = d.PATCH;
