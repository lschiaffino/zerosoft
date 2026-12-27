/**
 * El push de public/sw.js (Lines, Inbox, Talk, Track): cada push pide los avisos pendientes y cada pedido reclama
 * hasta 5. Cuando llegan varios mensajes juntos, el primer push ya muestra todos y los siguientes vuelven vacíos:
 * esos no agregan un aviso "Lines" en blanco, vuelven a mostrar en su lugar y sin sonar el último a la vista (cada
 * push sigue mostrando algo, como exigen los navegadores). Sin nada a la vista, el aviso genérico. Datos inventados.
 */
import { readFileSync } from 'fs';
import path from 'path';
import vm from 'vm';
import { describe, expect, it } from 'vitest';

type Options = { body?: string; tag?: string; silent?: boolean; data?: unknown };
type PushHandler = (event: { waitUntil: (p: Promise<unknown>) => void }) => void;

/** Carga public/sw.js con un `self` mínimo: la bandeja de avisos del sistema (un tag reemplaza) y el servidor. */
function serviceWorker(pending: Array<Array<{ title: string; body: string; url: string }>>) {
  const code = readFileSync(path.join(process.cwd(), 'public/sw.js'), 'utf8');
  let tray: Array<{ title: string } & Options> = [];
  const calls: Array<{ title: string } & Options> = [];
  const handlers: Record<string, PushHandler> = {};
  const self: Record<string, unknown> = {
    addEventListener: (name: string, fn: PushHandler) => {
      handlers[name] = fn;
    },
    location: { origin: 'https://app.test' },
    registration: {
      showNotification: async (title: string, options: Options) => {
        const n = { title, ...options };
        calls.push(n);
        tray = [...tray.filter((x) => !n.tag || x.tag !== n.tag), n];
      },
      getNotifications: async () => [...tray],
    },
  };
  let call = 0;
  const fetch = async () => new Response(JSON.stringify({ notifications: pending[call++] ?? [] }), { status: 200 });
  vm.runInNewContext(code, { self, URL, Response, console, fetch });
  const push = async () => {
    let done: Promise<unknown> = Promise.resolve();
    handlers.push({ waitUntil: (p) => (done = p) });
    await done;
  };
  return { tray: () => tray, calls, push };
}

describe('service worker: varios push seguidos', () => {
  it('el push que llega vacío después de uno que mostró los avisos no agrega uno en blanco', async () => {
    const sw = serviceWorker([
      [
        { title: 'Equipo', body: 'Ana: hola', url: '/app/lines/inbox/c1' },
        { title: 'Ventas', body: 'Beto: ¿lo ves?', url: '/app/lines/inbox/c2' },
      ],
      [],
    ]);
    await sw.push();
    await sw.push();
    expect(sw.tray().map((n) => n.body)).toEqual(['Ana: hola', 'Beto: ¿lo ves?']);
    // Cada push mostró algo: el segundo volvió a mostrar el último en su lugar, sin sonar.
    expect(sw.calls).toHaveLength(3);
    expect(sw.calls[2]).toMatchObject({ title: 'Ventas', body: 'Beto: ¿lo ves?', tag: '/app/lines/inbox/c2', silent: true });
  });

  it('sin avisos pendientes y nada a la vista, muestra el genérico (el navegador lo exige)', async () => {
    const sw = serviceWorker([[]]);
    await sw.push();
    expect(sw.tray()).toHaveLength(1);
    expect(sw.tray()[0].title).toBe('Lines');
  });
});
