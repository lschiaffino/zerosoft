import { NextRequest } from 'next/server';
import { crewActor, cJson } from '@/lib/crew/http';
import { workspaceForTerminal } from '@/lib/crew/workspaces';
import { crewFake, openWorkspacePty } from '@/lib/crew/runner';
import { isPaneId } from '@/lib/crew/ide';
import { CrewError } from '@/lib/crew/types';
import { isSessionId } from '@/lib/crew/chat';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// La conexión vive mientras la terminal está abierta; al cortarse, el navegador se reconecta y tmux la retoma.
export const maxDuration = 800;

/**
 * GET (WebSocket): la terminal interactiva de un workspace con VMs de verdad. El servidor abre la PTY de la VM
 * (Sandbox.openInteractive) y hace de puente: el token de la PTY y el comando que corre nunca pasan por el navegador.
 * Cada pestaña es una sesión de tmux en la VM (por su id): reconectar o abrir la página en otra ventana la retoma.
 *
 * Del navegador: binario = lo que se escribe; texto JSON { type: 'resize', cols, rows }. Al navegador: binario = la
 * salida; texto JSON { type: 'exit', code } o { type: 'error', error }. Solo la dueña, con el workspace listo.
 */
export async function GET(req: NextRequest) {
  const a = await crewActor();
  if ('res' in a) return a.res;
  const sp = req.nextUrl.searchParams;
  const tab = sp.get('tab') ?? '';
  const kind = sp.get('kind') === 'agent' ? 'agent' : 'terminal';
  const cols = Math.max(2, Math.min(500, Number(sp.get('cols')) || 80));
  const rows = Math.max(1, Math.min(300, Number(sp.get('rows')) || 24));
  // Una pestaña de agente que retoma una sesión guardada (un UUID; cualquier otra cosa, 400).
  const resume = sp.get('resume') ?? '';
  let row;
  try {
    if (!isPaneId(tab) || (resume && !isSessionId(resume))) throw new CrewError('invalid_input', 400);
    if (crewFake()) throw new CrewError('terminal_unavailable', 409);
    if ((req.headers.get('upgrade') ?? '').toLowerCase() !== 'websocket') throw new CrewError('invalid_input', 426);
    row = await workspaceForTerminal(a.actor, sp.get('w') ?? '');
  } catch (err) {
    if (err instanceof CrewError) return cJson({ error: err.code }, err.status);
    throw err;
  }
  const sandboxName = row.sandbox_name;
  const agent = row.agent;
  const { upgradeWebSocket } = await import('@vercel/functions');
  return upgradeWebSocket(async (client) => {
    await openWorkspacePty({ sandboxName, tab, kind, agent, cols, rows, resume }, client as unknown as Parameters<typeof openWorkspacePty>[1]);
  });
}
