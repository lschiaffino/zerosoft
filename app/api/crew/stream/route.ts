import { NextRequest } from 'next/server';
import { crewActor } from '@/lib/crew/http';
import { agentOf, getTask, settleTask, taskForStream } from '@/lib/crew/core';
import { runLogs } from '@/lib/crew/runner';
import { workspaceModelKeys } from '@/lib/crew/keys';
import { CrewError, isActive } from '@/lib/crew/types';
import { SSE_HEADERS, sseFrame } from '@/lib/realtime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Fluid: la conexión queda abierta unos minutos y el navegador se reconecta (y la salida se repite desde el principio).
export const maxDuration = 300;

const MAX_MS = 240_000;
const WAIT_START_MS = 2_000;

/**
 * Stream SSE de una tarea: la salida del agente en vivo, leída de su VM (no de la base: no se escribe nada mientras
 * corre). Frames: `reset` (empieza la salida desde cero), `out` (texto), `task` (estado nuevo), `bye` (reconectar).
 * Mismos permisos que leer la tarea: tuya, o compartida con un repo que también ves.
 */
export async function GET(req: NextRequest) {
  const a = await crewActor();
  if ('res' in a) return a.res;
  const id = new URL(req.url).searchParams.get('id') ?? '';
  try {
    await taskForStream(a.actor, id);
  } catch (err) {
    if (err instanceof CrewError) return new Response(JSON.stringify({ error: err.code }), { status: err.status, headers: { 'content-type': 'application/json', 'cache-control': 'private, no-store' } });
    throw err;
  }
  const actor = a.actor;
  const encoder = new TextEncoder();
  const abort = new AbortController();
  req.signal.addEventListener('abort', () => abort.abort());

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const started = Date.now();
      let closed = false;
      const write = (s: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(s));
        } catch {
          closed = true;
        }
      };
      const close = () => {
        if (closed) return;
        closed = true;
        abort.abort();
        try {
          controller.close();
        } catch {
          // ya cerrado
        }
      };
      const timer = setTimeout(() => {
        write(sseFrame('bye', {}));
        close();
      }, MAX_MS);
      write('retry: 3000\n\n');
      try {
        // En cola o arrancando: esperar (leyendo) a que corra.
        let task = await getTask(actor, id);
        while (task && (task.status === 'queued' || task.status === 'starting') && !abort.signal.aborted && Date.now() - started < MAX_MS - 5_000) {
          write(sseFrame('task', { status: task.status }));
          await new Promise((r) => setTimeout(r, WAIT_START_MS));
          task = await getTask(actor, id);
        }
        if (!task || abort.signal.aborted) return;
        if (task.status === 'running') {
          const row = await taskForStream(actor, id);
          write(sseFrame('reset', {}));
          let buf = '';
          let last = Date.now();
          // Las claves propias del workspace también salen de la salida en vivo; el corredor de prueba dice con cuál corre.
          const keys = await workspaceModelKeys(actor.ws).catch(() => ({}));
          const keySource = row.key_source === 'workspace' || row.key_source === 'server' ? row.key_source : '';
          const live = { branch: row.branch, prompt: row.follow_up || row.prompt, round: Number(row.round) || 0, setup: row.setup ?? '', keySource, keys, agent: agentOf(row.agent), model: row.model ?? '', sandboxName: row.sandbox_name, commandId: row.command_id } as const;
          for await (const chunk of runLogs(live, abort.signal)) {
            buf += chunk.data;
            if (buf.length > 4000 || Date.now() - last > 250) {
              write(sseFrame('out', { text: buf }));
              buf = '';
              last = Date.now();
            }
          }
          if (buf) write(sseFrame('out', { text: buf }));
          if (abort.signal.aborted) return;
          // La VM terminó: cerrar la tarea (si nadie lo hizo) y mandar el estado final.
          for (let i = 0; i < 5; i += 1) {
            await settleTask(id).catch(() => false);
            task = await getTask(actor, id);
            if (!task || !isActive(task.status)) break;
            await new Promise((r) => setTimeout(r, 1000));
          }
        }
        if (task) write(sseFrame('task', { status: task.status, done: !isActive(task.status) }));
      } catch {
        write(sseFrame('task', { error: 'stream_failed' }));
      } finally {
        clearTimeout(timer);
        close();
      }
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(stream, { headers: { ...SSE_HEADERS, 'x-robots-tag': 'noindex, nofollow' } });
}
