'use client';

import { useEffect, useState } from 'react';
import { fitDiagramSize, isMermaidLang, MERMAID_MAX, MERMAID_TYPES, mermaidSourceIsAllowed, mermaidSvgIsSafe, svgViewBoxSize } from '@/lib/mermaid-safe';

/**
 * Diagramas Mermaid en el cliente (Markdown de Track, el editor de issues y
 * projects, y los bloques de código de Docs).
 *
 * Seguridad: Mermaid no corre en la página. Dibuja en un iframe con sandbox
 * (origen opaco, sin cookies ni acceso a la página) y una política que no deja
 * pedir nada a la red (public/sandbox/mermaid.html): ni imágenes, ni CSS que
 * cargue algo, ni fuentes, ni fetch. Antes de mandarle el texto se descarta lo
 * que intentaría pedir algo (lib/mermaid-safe: sintaxis extendida, propiedades
 * de participantes, url(), escapes con barra invertida); allá corre con
 * securityLevel "strict", sin etiquetas HTML, con las claves que podrían
 * aflojarlo en `secure` y solo los tipos revisados (MERMAID_TYPES). El SVG
 * que vuelve pasa por DOMPurify sin foreignObject, links ni imágenes, se
 * revisa otra vez y se muestra como `<img>`: un SVG cargado como imagen no
 * corre scripts ni pide recursos.
 */

export interface MermaidImage {
  url: string;
  width: number;
  height: number;
}

export interface MermaidLabels {
  /** Texto alternativo de la imagen. */
  alt: string;
  /** Aviso cuando el diagrama no se puede dibujar (se ve el código). */
  error: string;
  /** Aviso cuando el diagrama usa un tipo u opciones que acá no se dibujan. */
  unsupported: string;
  /** Aviso cuando no se pudo cargar lo que dibuja (sin conexión, por ejemplo). */
  unavailable: string;
}

/** El aviso para cada motivo. */
export function mermaidErrorLabel(labels: MermaidLabels, error: MermaidError): string {
  return error === 'unsupported' ? labels.unsupported : error === 'unavailable' ? labels.unavailable : labels.error;
}

/** Un diagrama dibujado, o por qué no: error de sintaxis o algo que acá no se dibuja. */
/** Por qué no se dibujó: error de sintaxis, algo que acá no se dibuja, o el dibujante no estuvo disponible. */
export type MermaidError = 'syntax' | 'unsupported' | 'unavailable';
export type MermaidResult = { image: MermaidImage } | { error: MermaidError };

export type DiagramTheme = 'light' | 'dark';

/** Claves de config que el texto del diagrama no puede cambiar (directivas y front-matter). */
const SECURE_KEYS = [
  'secure',
  'securityLevel',
  'startOnLoad',
  'maxTextSize',
  'maxEdges',
  'suppressErrorRendering',
  'htmlLabels',
  'themeCSS',
  'themeVariables',
  'fontFamily',
  'altFontFamily',
  'arrowMarkerAbsolute',
  'dompurifyConfig',
];

// Solo los diagramas dibujados (los que fallan se vuelven a intentar: pudo ser un corte de red).
const cache = new Map<string, MermaidImage>();
const CACHE_MAX = 30;
// De a uno por vez (el iframe también los dibuja en fila).
let queue: Promise<unknown> = Promise.resolve();
let seq = 0;
/** Cuánto se espera al iframe (cargar Mermaid la primera vez y dibujar). */
const SANDBOX_TIMEOUT_MS = 20_000;

/** El tema de la página (data-theme o el del sistema). */
export function currentDiagramTheme(): DiagramTheme {
  if (typeof document === 'undefined') return 'light';
  const t = document.documentElement.dataset.theme;
  if (t === 'dark') return 'dark';
  if (t === 'light') return 'light';
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Llama a `fn` cuando cambia el tema (el de la app o el del sistema). */
export function onDiagramThemeChange(fn: () => void): () => void {
  const mo = new MutationObserver(fn);
  mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
  mq?.addEventListener('change', fn);
  return () => {
    mo.disconnect();
    mq?.removeEventListener('change', fn);
  };
}

/** El tema actual, al día (para volver a dibujar los diagramas al cambiarlo). */
export function useDiagramTheme(): DiagramTheme {
  const [theme, setTheme] = useState<DiagramTheme>(() => currentDiagramTheme());
  useEffect(() => {
    const update = () => setTheme(currentDiagramTheme());
    update();
    return onDiagramThemeChange(update);
  }, []);
  return theme;
}

/** El iframe con sandbox que dibuja (uno por página) y el canal que abrió para hablar con esta página. */
interface Sandbox {
  frame: HTMLIFrameElement;
  port: MessagePort;
}
let sandbox: Promise<Sandbox | null> | null = null;
/** El iframe actual, su canal (cuando avisa que está listo) y quien espera ese aviso. */
let current: { frame: HTMLIFrameElement; port: MessagePort | null; listener: (e: MessageEvent) => void } | null = null;
const pending = new Map<string, (r: { svg: string | null; error: string | null }) => void>();

/**
 * Descarta el iframe (se vuelve a crear con el próximo diagrama); lo pendiente sale como no disponible. Solo el
 * actual: un timer que quedó de uno viejo no tira el nuevo.
 */
function dropSandbox(frame: HTMLIFrameElement) {
  if (current?.frame !== frame) return;
  window.removeEventListener('message', current.listener);
  current.port?.close();
  current = null;
  sandbox = null;
  frame.remove();
  for (const [id, done] of pending) {
    pending.delete(id);
    done({ svg: null, error: 'unavailable' });
  }
}

/**
 * Los textos y los SVG van solo por un MessageChannel que abre el iframe y le pasa a esta página al cargar (con el
 * origen del sitio como destino): nada se manda a "cualquier ventana", y si el iframe llegara a cargar otra página,
 * esa no tiene el canal.
 */
function sandboxFrame(): Promise<Sandbox | null> {
  if (sandbox) return sandbox;
  sandbox = new Promise((resolve) => {
    const frame = document.createElement('iframe');
    // Si el iframe navegara a otra página (no debería: no hay cómo desde un diagrama), se descarta.
    let loads = 0;
    frame.addEventListener('load', () => {
      if (++loads > 1) dropSandbox(frame);
    });
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('aria-hidden', 'true');
    frame.setAttribute('tabindex', '-1');
    frame.title = 'Diagram renderer';
    // Un número al azar en el fragmento: el iframe lo devuelve al avisar que está listo. Una página que haya hecho
    // navegar al iframe (por ejemplo, desde afuera, si esta página quedó dentro de otra) no lo conoce.
    const nonce = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    frame.src = `/sandbox/mermaid.html#${nonce}`;
    frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1200px;height:800px;border:0;visibility:hidden;pointer-events:none;';
    const timer = window.setTimeout(() => {
      dropSandbox(frame);
      resolve(null);
    }, SANDBOX_TIMEOUT_MS);
    const listener = (e: MessageEvent) => {
      // Solo el primer aviso de nuestro iframe (su origen es opaco: se reconoce por la ventana), con su número y su
      // canal.
      if (e.source !== frame.contentWindow || e.origin !== 'null') return;
      const port = e.ports[0];
      const d = e.data as { type?: string; nonce?: string } | null;
      if (d?.type !== 'zs-mermaid-ready' || d.nonce !== nonce || !port || current?.frame !== frame || current.port) return;
      window.clearTimeout(timer);
      window.removeEventListener('message', listener);
      current.port = port;
      port.onmessage = (m: MessageEvent) => {
        const d = m.data as { type?: string; id?: string; svg?: string | null; error?: string | null } | null;
        if (d?.type !== 'zs-mermaid-result' || typeof d.id !== 'string') return;
        pending.get(d.id)?.({ svg: typeof d.svg === 'string' ? d.svg : null, error: typeof d.error === 'string' ? d.error : null });
        pending.delete(d.id);
      };
      resolve({ frame, port });
    };
    current = { frame, port: null, listener };
    window.addEventListener('message', listener);
    document.body.appendChild(frame);
  });
  return sandbox;
}

/** El SVG del diagrama, dibujado en el iframe; o por qué no. */
async function drawInSandbox(text: string, dark: boolean): Promise<{ svg: string } | { error: MermaidError }> {
  const box = await sandboxFrame();
  if (!box) return { error: 'unavailable' };
  const { frame, port } = box;
  if (!frame.isConnected) {
    // Lo sacaron de la página: el próximo diagrama arma otro.
    dropSandbox(frame);
    return { error: 'unavailable' };
  }
  const id = `zs-mermaid-${++seq}`;
  const reply = await new Promise<{ svg: string | null; error: string | null }>((resolve) => {
    const timer = window.setTimeout(() => {
      pending.delete(id);
      resolve({ svg: null, error: 'unavailable' });
      // Un iframe que no contesta se reemplaza: lo que sigue no espera detrás de él.
      dropSandbox(frame);
    }, SANDBOX_TIMEOUT_MS);
    pending.set(id, (r) => {
      window.clearTimeout(timer);
      resolve(r);
    });
    port.postMessage({ type: 'zs-mermaid-render', id, text, theme: dark ? 'dark' : 'light', types: [...MERMAID_TYPES], secure: SECURE_KEYS });
  });
  if (reply.svg) return { svg: reply.svg };
  // Mermaid no cargó en ese iframe (sin conexión): el próximo diagrama prueba con otro.
  if (reply.error === 'unavailable') dropSandbox(frame);
  return { error: reply.error === 'unsupported' || reply.error === 'unavailable' ? reply.error : 'syntax' };
}

async function draw(text: string, dark: boolean): Promise<MermaidResult> {
  try {
    const drawn = await drawInSandbox(text, dark);
    if (!('svg' in drawn)) return drawn;
    const svg = drawn.svg;
    // Un diagrama que usa HTML embebido (foreignObject) perdería el texto al sanearlo: se muestra el código.
    if (/<\s*foreignObject/i.test(svg)) return { error: 'unsupported' };
    const { default: DOMPurify } = await import('dompurify');
    const holder = DOMPurify.sanitize(svg, {
      USE_PROFILES: { svg: true, svgFilters: true },
      ADD_TAGS: ['style'],
      FORBID_TAGS: ['foreignObject', 'a', 'image', 'script', 'iframe', 'object', 'embed'],
      FORBID_ATTR: ['href', 'xlink:href'],
      RETURN_DOM: true,
    }) as HTMLElement;
    const root = holder.querySelector('svg');
    if (!root) return { error: 'syntax' };
    // Tamaño propio (el viewBox): como imagen, un SVG con width="100%" no tiene ancho.
    root.removeAttribute('style');
    root.removeAttribute('width');
    root.removeAttribute('height');
    const box = svgViewBoxSize(`<svg viewBox="${root.getAttribute('viewBox') ?? ''}">`);
    if (!box) return { error: 'syntax' };
    // Uno gigante (por su config o por miles de nodos) se achica: no estira la página.
    const size = fitDiagramSize(box);
    root.setAttribute('width', String(size.width));
    root.setAttribute('height', String(size.height));
    const xml = new XMLSerializer().serializeToString(root);
    if (!mermaidSvgIsSafe(xml)) return { error: 'unsupported' };
    return { image: { url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`, ...size } };
  } catch {
    return { error: 'syntax' };
  }
}

/**
 * El diagrama de `source` como imagen, o por qué no se dibuja. `stillWanted`: si cuando le toca el turno ya no
 * hace falta (el texto cambió), no se dibuja.
 */
export function renderMermaid(
  source: string,
  theme: DiagramTheme = currentDiagramTheme(),
  stillWanted: () => boolean = () => true,
): Promise<MermaidResult> {
  // Mermaid lee un \r como fin de línea: se normaliza antes de revisar el texto, y se dibuja el mismo que se revisó.
  const text = source.replace(/\r\n?/g, '\n').trim();
  if (!text || typeof window === 'undefined') return Promise.resolve({ error: 'syntax' });
  if (text.length > MERMAID_MAX || !mermaidSourceIsAllowed(text)) return Promise.resolve({ error: 'unsupported' });
  const key = `${theme}\u0000${text}`;
  const hit = cache.get(key);
  if (hit) return Promise.resolve({ image: hit });
  const run = async (): Promise<MermaidResult> => {
    if (!stillWanted()) return { error: 'syntax' };
    const again = cache.get(key);
    if (again) return { image: again };
    const result = await draw(text, theme === 'dark');
    if ('image' in result) {
      cache.set(key, result.image);
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
    }
    return result;
  };
  const p = queue.then(run, run);
  queue = p;
  return p;
}

/** `<img>` del diagrama (para las vistas que arman el DOM a mano). */
export function mermaidImg(image: MermaidImage, alt: string): HTMLImageElement {
  const img = document.createElement('img');
  img.className = 'zs-mermaid-img';
  img.src = image.url;
  img.width = image.width;
  img.height = image.height;
  img.alt = alt;
  img.decoding = 'async';
  img.draggable = false;
  img.setAttribute('data-testid', 'mermaid-diagram');
  return img;
}

/**
 * Markdown ya renderizado (MarkdownView): cada `.track-mermaid` (un bloque
 * ```mermaid) muestra su diagrama arriba del código; si no se puede dibujar,
 * queda el código con un aviso. Con otro tema, se vuelve a dibujar.
 */
export function hydrateMarkdownMermaid(root: HTMLElement, labels: MermaidLabels, theme: DiagramTheme): () => void {
  let alive = true;
  const boxes = Array.from(root.querySelectorAll<HTMLElement>('.track-mermaid')).filter((b) => b.dataset.mermaidTheme !== theme);
  for (const box of boxes) {
    const source = box.querySelector('code')?.textContent ?? '';
    // Con otro tema, el diagrama de antes queda hasta que llega el nuevo (sin salto).
    if (box.dataset.mermaid !== 'ok') box.dataset.mermaid = 'loading';
    box.dataset.mermaidTheme = theme;
    void renderMermaid(source, theme, () => alive && box.isConnected).then((result) => {
      if (!alive || !box.isConnected) return;
      box.querySelectorAll(':scope > .zs-mermaid, :scope > .zs-mermaid-error').forEach((n) => n.remove());
      if (!('image' in result)) {
        box.dataset.mermaid = 'error';
        const note = document.createElement('p');
        note.className = 'zs-mermaid-error';
        note.textContent = mermaidErrorLabel(labels, result.error);
        box.appendChild(note);
        return;
      }
      box.dataset.mermaid = 'ok';
      const fig = document.createElement('figure');
      fig.className = 'zs-mermaid';
      fig.appendChild(mermaidImg(result.image, labels.alt));
      box.insertBefore(fig, box.firstChild);
    });
  }
  return () => {
    alive = false;
    // Los que no llegaron a dibujarse se vuelven a tomar en la próxima pasada.
    for (const box of boxes) {
      if (box.dataset.mermaid === 'loading') {
        delete box.dataset.mermaid;
        delete box.dataset.mermaidTheme;
      }
    }
  };
}

const PREVIEW = 'rt-mermaid-preview';
const previewOf = new WeakMap<HTMLElement, HTMLElement>();
const previewKey = new WeakMap<HTMLElement, string>();

/**
 * Editor (RichEditor): debajo de cada bloque ```mermaid va una vista del
 * diagrama que no se edita ni se guarda (`.rt-mermaid-preview[data-rt-skip]`,
 * lib/track-richtext). Cada bloque conserva su vista (si quedó en otro lugar,
 * vuelve debajo del bloque); se quitan las que quedaron sueltas.
 */
export function syncEditorMermaid(root: HTMLElement, labels: MermaidLabels, theme: DiagramTheme = currentDiagramTheme()): void {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('pre[data-lang]')).filter((pre) => isMermaidLang(pre.dataset.lang));
  const keep = new Set<HTMLElement>();
  for (const pre of blocks) {
    const source = (pre.textContent ?? '').replace(/​/g, '').trim();
    let preview = previewOf.get(pre);
    if (!preview || !root.contains(preview)) {
      preview = document.createElement('div');
      preview.className = PREVIEW;
      preview.contentEditable = 'false';
      preview.setAttribute('data-rt-skip', '');
      previewOf.set(pre, preview);
    }
    if (pre.nextElementSibling !== preview) pre.after(preview);
    keep.add(preview);
    const key = `${theme}\u0000${source}`;
    if (previewKey.get(preview) === key) continue;
    previewKey.set(preview, key);
    const target = preview;
    void renderMermaid(source, theme, () => previewKey.get(target) === key && target.isConnected).then((result) => {
      if (!target.isConnected || previewKey.get(target) !== key) return;
      if (!('image' in result)) {
        if (!source) {
          target.replaceChildren();
          return;
        }
        // Mientras se escribe y el texto no dibuja, queda el último diagrama bueno (sin parpadeo), con el aviso debajo.
        const note = document.createElement('p');
        note.className = 'zs-mermaid-error';
        note.textContent = mermaidErrorLabel(labels, result.error);
        const last = target.querySelector('img');
        target.replaceChildren(...(last ? [last, note] : [note]));
        return;
      }
      target.replaceChildren(mermaidImg(result.image, labels.alt));
    });
  }
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(`.${PREVIEW}`))) {
    if (!keep.has(el)) el.remove();
  }
}
