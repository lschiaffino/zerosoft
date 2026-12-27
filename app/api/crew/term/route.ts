import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, parseBody, withCrew } from '@/lib/crew/http';
import { workspaceForTerminal } from '@/lib/crew/workspaces';
import { crewFake } from '@/lib/crew/runner';
import { fakeAttach, fakeInput, fakeResize, type FakeKind } from '@/lib/crew/term-fake';
import { isPaneId } from '@/lib/crew/ide';
import { CrewError, WS_LIMITS } from '@/lib/crew/types';
import { isSessionId } from '@/lib/crew/chat';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/**
 * La terminal de un workspace con el corredor de prueba (CREW_RUNNER_FAKE=1): GET devuelve la salida desde `since`
 * (el navegador la pide seguido mientras algo pasa y de a un segundo si no; sin conexiones abiertas, así las pruebas
 * pueden esperar a que la red quede quieta) y POST lo que se escribe. Con VMs de verdad las terminales van por
 * WebSocket a la VM y esta ruta responde 409. Solo la dueña del workspace, con el workspace listo.
 *
 * GET: { out: texto, seq: hasta dónde va, reset: `out` es la salida entera, exited }.
 */
function kindOf(v: string | null): FakeKind {
  return v === 'agent' ? 'agent' : 'terminal';
}

export async function GET(req: NextRequest) {
  return withCrew(async ({ actor }) => {
    const sp = req.nextUrl.searchParams;
    const tab = sp.get('tab') ?? '';
    if (!isPaneId(tab)) throw new CrewError('invalid_input', 400);
    const row = await workspaceForTerminal(actor, sp.get('w') ?? '');
    if (!crewFake()) throw new CrewError('terminal_unavailable', 409);
    const resume = sp.get('resume') ?? '';
    if (resume && !isSessionId(resume)) throw new CrewError('invalid_input', 400);
    const opts = { kind: kindOf(sp.get('kind')), agent: row.agent, branch: row.branch, repo: row.repo, resume };
    const att = fakeAttach(row.id, tab, opts, Number(sp.get('since') ?? '-1'), () => {});
    att.detach();
    return cJson({ out: att.replay, seq: att.seq, reset: att.reset, exited: att.exited });
  });
}

const inputSchema = z.object({
  w: z.string().min(1).max(64),
  tab: z.string().refine(isPaneId),
  kind: z.enum(['agent', 'terminal']),
  data: z.string().max(WS_LIMITS.input).optional(),
  cols: z.number().int().min(2).max(500).optional(),
  rows: z.number().int().min(1).max(300).optional(),
  resume: z.string().refine(isSessionId).optional(),
});

/** POST: teclas, pegados y Ctrl+C (`data`) o el tamaño nuevo de la terminal (`cols`, `rows`). */
export async function POST(req: NextRequest) {
  return withCrew(async ({ actor }) => {
    const body = await parseBody(req, inputSchema, WS_LIMITS.input * 2);
    const row = await workspaceForTerminal(actor, body.w);
    if (!crewFake()) throw new CrewError('terminal_unavailable', 409);
    const opts = { kind: body.kind, agent: row.agent, branch: row.branch, repo: row.repo, resume: body.resume };
    if (body.cols && body.rows) fakeResize(row.id, body.tab, opts, body.cols, body.rows);
    if (body.data) fakeInput(row.id, body.tab, opts, body.data);
    return cJson({ ok: true });
  });
}
