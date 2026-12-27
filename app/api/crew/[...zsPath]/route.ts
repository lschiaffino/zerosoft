// Generado por scripts/consolidate-routes.mjs: no editar a mano.
// Agrupa rutas dinámicas en un solo catch-all para no pasar el límite de
// rutas de Vercel. Los handlers viven en lib/routes/ (ver docs/routes-budget.md).
import { createDispatcher } from '@/lib/routes/dispatch';
import * as m0 from '@/lib/routes/crew/tasks/[id]/route';
import * as m1 from '@/lib/routes/crew/tasks/[id]/cancel/route';
import * as m2 from '@/lib/routes/crew/tasks/[id]/diff/route';
import * as m3 from '@/lib/routes/crew/tasks/[id]/follow-up/route';
import * as m4 from '@/lib/routes/crew/tasks/[id]/pr/route';
import * as m5 from '@/lib/routes/crew/tasks/[id]/pr-feedback/route';
import * as m6 from '@/lib/routes/crew/tasks/[id]/pr-text/route';
import * as m7 from '@/lib/routes/crew/workspaces/[id]/route';
import * as m8 from '@/lib/routes/crew/workspaces/[id]/attention/route';
import * as m9 from '@/lib/routes/crew/workspaces/[id]/chat/route';
import * as m10 from '@/lib/routes/crew/workspaces/[id]/diff/route';
import * as m11 from '@/lib/routes/crew/workspaces/[id]/files/route';
import * as m12 from '@/lib/routes/crew/workspaces/[id]/pr/route';
import * as m13 from '@/lib/routes/crew/workspaces/[id]/pr-feedback/route';
import * as m14 from '@/lib/routes/crew/workspaces/[id]/preview/route';
import * as m15 from '@/lib/routes/crew/workspaces/[id]/prompt/route';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const d = createDispatcher('zsPath', [
  { pattern: 'tasks/[id]', mod: m0 }, // lib/routes/crew/tasks/[id]
  { pattern: 'tasks/[id]/cancel', mod: m1 }, // lib/routes/crew/tasks/[id]/cancel
  { pattern: 'tasks/[id]/diff', mod: m2 }, // lib/routes/crew/tasks/[id]/diff
  { pattern: 'tasks/[id]/follow-up', mod: m3 }, // lib/routes/crew/tasks/[id]/follow-up
  { pattern: 'tasks/[id]/pr', mod: m4 }, // lib/routes/crew/tasks/[id]/pr
  { pattern: 'tasks/[id]/pr-feedback', mod: m5 }, // lib/routes/crew/tasks/[id]/pr-feedback
  { pattern: 'tasks/[id]/pr-text', mod: m6 }, // lib/routes/crew/tasks/[id]/pr-text
  { pattern: 'workspaces/[id]', mod: m7 }, // lib/routes/crew/workspaces/[id]
  { pattern: 'workspaces/[id]/attention', mod: m8 }, // lib/routes/crew/workspaces/[id]/attention
  { pattern: 'workspaces/[id]/chat', mod: m9 }, // lib/routes/crew/workspaces/[id]/chat
  { pattern: 'workspaces/[id]/diff', mod: m10 }, // lib/routes/crew/workspaces/[id]/diff
  { pattern: 'workspaces/[id]/files', mod: m11 }, // lib/routes/crew/workspaces/[id]/files
  { pattern: 'workspaces/[id]/pr', mod: m12 }, // lib/routes/crew/workspaces/[id]/pr
  { pattern: 'workspaces/[id]/pr-feedback', mod: m13 }, // lib/routes/crew/workspaces/[id]/pr-feedback
  { pattern: 'workspaces/[id]/preview', mod: m14 }, // lib/routes/crew/workspaces/[id]/preview
  { pattern: 'workspaces/[id]/prompt', mod: m15 }, // lib/routes/crew/workspaces/[id]/prompt
]);

export const GET = d.GET;
export const HEAD = d.HEAD;
export const OPTIONS = d.OPTIONS;
export const POST = d.POST;
export const PUT = d.PUT;
export const DELETE = d.DELETE;
export const PATCH = d.PATCH;
