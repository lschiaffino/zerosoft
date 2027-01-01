/**
 * Tope de espera para los webhooks de WhatsApp (Lines e Inbox). Server-only.
 *
 * Si la base anda lenta, un aviso tardaba más de 60 s, Vercel lo cortaba y el
 * servidor de WhatsApp lo reintentaba hasta 10 veces: cada aviso lento se
 * multiplicaba, ocupaba más conexiones y Turso terminaba rechazando todo
 * ("connections limit exceeded"), también las páginas de la app.
 *
 * Con este tope, si el trabajo no termina en WEBHOOK_BUDGET_MS se contesta 202
 * y el trabajo sigue en la misma función hasta terminar (after() de Next). Lo
 * normal (menos de un segundo) no cambia: se contesta con el resultado, y un
 * mensaje que no se pudo guardar sigue dando 500 para que se reintente. Lo que
 * falle después del 202 queda en el log; el sync después de una caída
 * (lib/wa-outage-resync.ts) lo vuelve a traer de WhatsApp.
 */
import { after } from 'next/server';

export const WEBHOOK_BUDGET_MS = 20_000;

export type BudgetResult<T> = { done: true; value: T } | { done: false };

export async function withinBudget<T>(work: Promise<T>, label: string, ms = WEBHOOK_BUDGET_MS): Promise<BudgetResult<T>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<BudgetResult<T>>((resolve) => {
    timer = setTimeout(() => resolve({ done: false }), ms);
  });
  try {
    const res = await Promise.race([work.then((value) => ({ done: true as const, value })), late]);
    if (!res.done) {
      const rest = work.then(
        () => undefined,
        (err) => console.error(`[webhook-slow] ${label} falló después del 202:`, err instanceof Error ? err.message : err),
      );
      try {
        after(rest);
      } catch {
        // Fuera de un request (tests): la promesa sigue igual y su error ya quedó atrapado.
      }
      console.warn(`[webhook-slow] ${label} pasó ${ms} ms: 202 y sigue en segundo plano`);
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
}
