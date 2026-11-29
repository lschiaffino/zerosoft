/**
 * Iframes con sandbox para trabajar con texto ajeno sin red (public/sandbox/*.html): Mermaid en Track y Docs
 * (components/mermaid.ts) y el paso de Mermaid a formas en Board (lib/board/mermaid-to-excalidraw-sandbox.ts).
 *
 * Cada página de sandbox va en un iframe `sandbox="allow-scripts"` (origen opaco: sin cookies ni acceso a esta
 * página) con una política que no deja pedir nada a la red. Al cargar abre un MessageChannel y le pasa un extremo a
 * esta página, con el número al azar que esta página le puso en el fragmento: los pedidos y las respuestas van solo
 * por ese canal (nada se manda a "cualquier ventana", y si el iframe llegara a cargar otra página, esa no tiene ni
 * el canal ni el número). Uno por página de sandbox; si no contesta, se descarta y el próximo pedido arma otro.
 * Solo en el navegador.
 */

/**
 * El aviso de que el iframe está listo. Los diagramas de Track y Docs (public/sandbox/mermaid-render.js) mandan el
 * nombre que ya usaban, así una pestaña abierta con la versión anterior de la página sigue andando.
 */
const READY_TYPES = new Set(['zs-sandbox-ready', 'zs-mermaid-ready']);

/** Lo que tarda como mucho en cargar (Mermaid pesa unos MB) o en contestar un pedido. */
export const SANDBOX_TIMEOUT_MS = 20_000;

interface Frame {
  frame: HTMLIFrameElement;
  port: MessagePort;
}

interface Slot {
  ready: Promise<Frame | null> | null;
  current: { frame: HTMLIFrameElement; port: MessagePort | null; listener: (e: MessageEvent) => void } | null;
  pending: Map<string, (reply: Record<string, unknown> | null) => void>;
}

const slots = new Map<string, Slot>();
let seq = 0;

function slotFor(path: string): Slot {
  let slot = slots.get(path);
  if (!slot) {
    slot = { ready: null, current: null, pending: new Map() };
    slots.set(path, slot);
  }
  return slot;
}

/**
 * Descarta el iframe de `slot` (el próximo pedido arma otro); lo pendiente vuelve sin respuesta. Solo el actual: un
 * timer que quedó de uno viejo no tira el nuevo.
 */
function drop(slot: Slot, frame: HTMLIFrameElement) {
  if (slot.current?.frame !== frame) return;
  window.removeEventListener('message', slot.current.listener);
  slot.current.port?.close();
  slot.current = null;
  slot.ready = null;
  frame.remove();
  for (const [id, done] of slot.pending) {
    slot.pending.delete(id);
    done(null);
  }
}

function open(path: string, slot: Slot): Promise<Frame | null> {
  if (slot.ready) return slot.ready;
  slot.ready = new Promise((resolve) => {
    const frame = document.createElement('iframe');
    // Si el iframe navegara a otra página (no debería: no hay cómo desde el texto), se descarta.
    let loads = 0;
    frame.addEventListener('load', () => {
      if (++loads > 1) drop(slot, frame);
    });
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('tabindex', '-1');
    frame.title = 'Sandbox';
    // Un número al azar en el fragmento: el iframe lo devuelve al avisar que está listo. Una página que haya hecho
    // navegar al iframe (por ejemplo, desde afuera, si esta página quedó dentro de otra) no lo conoce.
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    frame.src = `${path}#${nonce}`;
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1200px;height:800px;border:0;visibility:hidden;pointer-events:none;';
    const timer = window.setTimeout(() => {
      drop(slot, frame);
      resolve(null);
    }, SANDBOX_TIMEOUT_MS);
    const listener = (e: MessageEvent) => {
      // Solo el primer aviso de nuestro iframe (su origen es opaco: se reconoce por la ventana), con su número y su
      // canal.
      if (e.source !== frame.contentWindow || e.origin !== 'null') return;
      const port = e.ports[0];
      const d = e.data as { type?: string; nonce?: string } | null;
      if (!READY_TYPES.has(d?.type ?? '') || d?.nonce !== nonce || !port || slot.current?.frame !== frame || slot.current.port) return;
      window.clearTimeout(timer);
      window.removeEventListener('message', listener);
      slot.current.port = port;
      port.onmessage = (m: MessageEvent) => {
        const reply = m.data as Record<string, unknown> | null;
        if (!reply || typeof reply.id !== 'string') return;
        slot.pending.get(reply.id)?.(reply);
        slot.pending.delete(reply.id);
      };
      resolve({ frame, port });
    };
    slot.current = { frame, port: null, listener };
    window.addEventListener('message', listener);
    document.body.appendChild(frame);
  });
  return slot.ready;
}

/**
 * Manda `message` (con un id) al iframe de `path` y devuelve su respuesta, o null si no hay iframe o no contestó a
 * tiempo (en ese caso se descarta y el próximo pedido arma otro).
 */
export async function sandboxRequest<T extends Record<string, unknown>>(path: string, message: Record<string, unknown>, timeoutMs = SANDBOX_TIMEOUT_MS): Promise<T | null> {
  if (typeof window === 'undefined') return null;
  const slot = slotFor(path);
  const box = await open(path, slot);
  if (!box) return null;
  const { frame, port } = box;
  if (!frame.isConnected) {
    // Lo sacaron de la página: el próximo pedido arma otro.
    drop(slot, frame);
    return null;
  }
  const id = `zs-sandbox-${++seq}`;
  return new Promise<T | null>((resolve) => {
    const timer = window.setTimeout(() => {
      slot.pending.delete(id);
      resolve(null);
      // Un iframe que no contesta se reemplaza: lo que sigue no espera detrás de él.
      drop(slot, frame);
    }, timeoutMs);
    slot.pending.set(id, (reply) => {
      window.clearTimeout(timer);
      resolve(reply as T | null);
    });
    port.postMessage({ ...message, id });
  });
}

/** Descarta el iframe de `path` (por ejemplo, si avisó que no pudo cargar lo suyo): el próximo pedido arma otro. */
export function resetSandbox(path: string): void {
  const slot = slots.get(path);
  if (slot?.current) drop(slot, slot.current.frame);
}
