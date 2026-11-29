/**
 * Board: Mermaid a formas de Excalidraw, sin correr Mermaid en la página.
 *
 * Excalidraw importa `@excalidraw/mermaid-to-excalidraw` para el diálogo de texto a diagrama (la pestaña Mermaid y
 * lo que escribe la IA) y para pegar un texto que parece Mermaid. Ese conversor dibuja el diagrama con Mermaid en la
 * página para medirlo, y el texto (escrito, pegado de cualquier lado o escrito por la IA) puede hacer que el
 * navegador pida cosas afuera mientras se dibuja. next.config.mjs hace que ese import resuelva a este archivo: el
 * conversor real corre en un iframe con sandbox y sin red (public/sandbox/mermaid-excalidraw.html) y acá vuelven
 * solo las formas y, para los tipos que van como imagen, el SVG como data URL (que Excalidraw muestra como imagen).
 */
import { sandboxRequest, resetSandbox } from '@/lib/sandbox-frame';

const SANDBOX_PAGE = '/sandbox/mermaid-excalidraw.html';
/** Lo mismo que acepta el conversor (maxTextSize). */
const MAX_DEFINITION = 50_000;
/** Un tope para lo que vuelve del iframe. */
const MAX_ELEMENTS = 5_000;
const MAX_FILE_CHARS = 5_000_000;

export interface MermaidConfig {
  themeVariables?: { fontSize?: string };
  [key: string]: unknown;
}

export interface SandboxedBinaryFile {
  id: string;
  mimeType: 'image/svg+xml';
  dataURL: string;
  created?: number;
}

export interface MermaidToExcalidrawResult {
  elements: Array<Record<string, unknown>>;
  files?: Record<string, SandboxedBinaryFile>;
}

/** Los tipos de forma que arma el conversor (nada de iframes, embebidos ni dibujo libre). */
const ELEMENT_TYPES = new Set(['rectangle', 'ellipse', 'diamond', 'arrow', 'line', 'text', 'image', 'frame']);

/**
 * Solo las formas que arma el conversor: sin datos propios de Excalidraw (customData) y con link solo si es http(s)
 * (el conversor lo pone desde un `click … href` de un flowchart; se abre recién con un clic).
 */
function cleanElements(raw: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(raw)) return [];
  const out: Array<Record<string, unknown>> = [];
  for (const e of raw) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) continue;
    const { customData: _drop, link, ...rest } = e as Record<string, unknown>;
    if (typeof rest.type !== 'string' || !ELEMENT_TYPES.has(rest.type)) continue;
    out.push(typeof link === 'string' && /^https?:\/\//i.test(link) ? { ...rest, link } : rest);
    if (out.length >= MAX_ELEMENTS) break;
  }
  return out;
}

/** Solo imágenes SVG como data URL: lo único que el conversor devuelve como archivo. */
function cleanFiles(raw: unknown): Record<string, SandboxedBinaryFile> {
  const out: Record<string, SandboxedBinaryFile> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const f = value as { mimeType?: unknown; dataURL?: unknown; created?: unknown } | null;
    if (!f || f.mimeType !== 'image/svg+xml' || typeof f.dataURL !== 'string') continue;
    if (!f.dataURL.startsWith('data:image/svg+xml;base64,') || f.dataURL.length > MAX_FILE_CHARS) continue;
    out[key] = { id: key, mimeType: 'image/svg+xml', dataURL: f.dataURL, ...(typeof f.created === 'number' ? { created: f.created } : {}) };
  }
  return out;
}

function fontSizeOf(config?: MermaidConfig): number | undefined {
  const n = Number.parseInt(String(config?.themeVariables?.fontSize ?? ''), 10);
  return Number.isFinite(n) && n > 0 && n <= 200 ? n : undefined;
}

// De a uno por vez (el diálogo de texto a diagrama convierte mientras se escribe): el tiempo de cada pedido corre
// recién cuando se manda, así una fila de pedidos no hace descartar el iframe.
let queue: Promise<unknown> = Promise.resolve();

/** Como `parseMermaidToExcalidraw` del conversor de Excalidraw, pero en el iframe con sandbox. Tira un Error si no se puede. */
export async function parseMermaidToExcalidraw(definition: string, config?: MermaidConfig): Promise<MermaidToExcalidrawResult> {
  const text = String(definition ?? '');
  if (!text.trim()) throw new Error('Empty diagram');
  if (text.length > MAX_DEFINITION) throw new Error('Diagram too large');
  const ask = () => sandboxRequest<{ elements?: unknown; files?: unknown; error?: unknown }>(SANDBOX_PAGE, { type: 'zs-m2e-parse', text, fontSize: fontSizeOf(config) });
  const pending = queue.then(ask, ask);
  queue = pending.catch(() => undefined);
  const reply = await pending;
  if (!reply) throw new Error('Mermaid could not be loaded. Try again.');
  if (reply.error === 'unavailable') {
    // No cargó Mermaid en ese iframe (sin conexión): el próximo intento arma otro.
    resetSandbox(SANDBOX_PAGE);
    throw new Error('Mermaid could not be loaded. Try again.');
  }
  if (typeof reply.error === 'string') throw new Error(reply.error);
  return { elements: cleanElements(reply.elements), files: cleanFiles(reply.files) };
}
