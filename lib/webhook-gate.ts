/**
 * Tope de webhooks de WhatsApp trabajando a la vez con la base, por instancia
 * de la función (Lines e Inbox comparten el mismo). Server-only.
 *
 * El 2/1/2027 una línea mandó ~1000 webhooks por minuto (tildes de entregado y
 * leído, un MESSAGES_UPDATE por tilde). Cada uno abría su trabajo con Turso a
 * la vez que los demás, también lo que seguía después del 202
 * (lib/webhook-budget.ts), y Turso rechazó todo ("connections limit
 * exceeded"): se cayeron también las páginas de la app.
 *
 * Con el tope, como mucho WEBHOOK_MAX_INFLIGHT webhooks usan la base a la vez;
 * el lugar se libera recién cuando termina su trabajo, aunque ya se haya
 * contestado 202. Los que llegan con el cupo lleno esperan en fila (como mucho
 * WEBHOOK_MAX_WAIT_MS); si la fila está llena o la espera se vence se contesta
 * 503 enseguida, sin tocar la base. Perder nada: Evolution 2.4.0 reintenta todo
 * lo que no es 2xx salvo 400/401/403/404/422 (hasta 10 veces, de 5 s a 5 min,
 * webhook.controller.ts retryWebhookRequest), y la Cloud API de Meta reintenta
 * por horas. Lo normal (unos pocos a la vez) no espera nada.
 */
import { NextResponse } from 'next/server';

function envInt(name: string, fallback: number, min: number, max: number): number {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
}

export const WEBHOOK_MAX_INFLIGHT = envInt('WEBHOOK_MAX_INFLIGHT', 8, 1, 200);
export const WEBHOOK_MAX_QUEUE = envInt('WEBHOOK_MAX_QUEUE', 64, 0, 5000);
export const WEBHOOK_MAX_WAIT_MS = 8_000;

type Waiter = { resolve: (release: (() => void) | null) => void; timer: ReturnType<typeof setTimeout> };

export interface WebhookGate {
  /** Un lugar (devuelve cómo soltarlo) o null si hay que contestar 503. */
  acquire(): Promise<(() => void) | null>;
  stats(): { active: number; waiting: number; shed: number };
}

export function createWebhookGate(max = WEBHOOK_MAX_INFLIGHT, maxQueue = WEBHOOK_MAX_QUEUE, maxWaitMs = WEBHOOK_MAX_WAIT_MS): WebhookGate {
  let active = 0;
  let shed = 0;
  const queue: Waiter[] = [];
  const releaser = () => {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const next = queue.shift();
      if (next) {
        // El lugar pasa directo al que espera: active no cambia.
        clearTimeout(next.timer);
        next.resolve(releaser());
      } else active--;
    };
  };
  return {
    acquire() {
      if (active < max) {
        active++;
        return Promise.resolve(releaser());
      }
      if (queue.length >= maxQueue) {
        shed++;
        return Promise.resolve(null);
      }
      return new Promise((resolve) => {
        const w: Waiter = {
          resolve,
          timer: setTimeout(() => {
            const i = queue.indexOf(w);
            if (i >= 0) queue.splice(i, 1);
            shed++;
            resolve(null);
          }, maxWaitMs),
        };
        queue.push(w);
      });
    },
    stats: () => ({ active, waiting: queue.length, shed }),
  };
}

const shared = createWebhookGate();

/**
 * Corre el webhook con un lugar del tope. `keep` recibe el trabajo con la base
 * que puede seguir después de contestar (el 202 de withinBudget): el lugar se
 * suelta cuando termina eso, no cuando sale la respuesta.
 */
export async function gatedWebhook(
  label: string,
  run: (keep: (work: Promise<unknown>) => void) => Promise<NextResponse>,
  gate: WebhookGate = shared,
): Promise<NextResponse> {
  const release = await gate.acquire();
  if (!release) {
    const s = gate.stats();
    console.warn(`[webhook-gate] ${label}: cupo lleno (${s.active} trabajando, ${s.waiting} en fila, ${s.shed} rechazados): 503`);
    return new NextResponse('busy', { status: 503, headers: { 'retry-after': '10' } });
  }
  let kept: Promise<unknown> | null = null;
  try {
    return await run((work) => {
      kept = work;
    });
  } finally {
    const pending = kept as Promise<unknown> | null;
    if (pending) pending.then(release, release);
    else release();
  }
}
