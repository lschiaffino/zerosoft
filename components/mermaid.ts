'use client';

import { useEffect, useState } from 'react';
import { isMermaidLang, MERMAID_MAX, MERMAID_TYPES, mermaidSourceIsAllowed, mermaidSvgIsSafe, svgViewBoxSize } from '@/lib/mermaid-safe';

/**
 * Diagramas Mermaid en el cliente (Markdown de Track, el editor de issues y
 * projects, y los bloques de código de Docs). Mermaid y DOMPurify se cargan
 * solo cuando hay un diagrama.
 *
 * Seguridad: Mermaid corre con securityLevel "strict" (sin clics) y sin
 * etiquetas HTML, y las claves que podrían aflojarlo (htmlLabels, themeCSS,
 * themeVariables…) quedan en `secure`, así una directiva %%{init}%% o el
 * front-matter no las cambian. Solo se dibujan los tipos revisados
 * (MERMAID_TYPES), sin nodos extendidos ni propiedades de participantes, y
 * mientras dibuja no puede quedar ninguna imagen ni link en lo que Mermaid
 * sanea (hooks de DOMPurify): nada se pide afuera. El SVG pasa por DOMPurify sin
 * foreignObject, links ni imágenes, se revisa otra vez (lib/mermaid-safe) y
 * se muestra como `<img>`: un SVG cargado como imagen no corre scripts ni
 * pide recursos.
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
}

/** Un diagrama dibujado, o por qué no: error de sintaxis o algo que acá no se dibuja. */
export type MermaidResult = { image: MermaidImage } | { error: 'syntax' | 'unsupported' };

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
// Mientras Mermaid dibuja: lo que sanea no puede traer imágenes, medios ni links (nada que pida algo afuera).
let drawing = false;
const DROP_TAGS = new Set(['img', 'image', 'video', 'audio', 'source', 'picture', 'iframe', 'object', 'embed', 'link', 'track', 'input']);
const DROP_ATTRS = ['src', 'srcset', 'href', 'xlink:href', 'poster', 'background', 'action', 'formaction', 'data'];
let hooked = false;
const CACHE_MAX = 30;
// Mermaid no admite dos render a la vez: van en fila.
let queue: Promise<unknown> = Promise.resolve();
let seq = 0;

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

/** Donde Mermaid dibuja (lo necesita en el documento para medir el texto): fuera de la vista y del lector de pantalla. */
function renderHost(): HTMLElement {
  let host = document.getElementById('zs-mermaid-host');
  if (!host) {
    host = document.createElement('div');
    host.id = 'zs-mermaid-host';
    host.setAttribute('aria-hidden', 'true');
    host.style.cssText = 'position:fixed;left:-10000px;top:0;width:1200px;visibility:hidden;pointer-events:none;';
    document.body.appendChild(host);
  }
  return host;
}

async function draw(text: string, dark: boolean): Promise<MermaidResult> {
  const id = `zs-mermaid-${++seq}`;
  try {
    const [{ default: mermaid }, { default: DOMPurify }] = await Promise.all([import('mermaid'), import('dompurify')]);
    // Mermaid sanea las etiquetas con esta misma copia de DOMPurify: mientras dibuja, nada de imágenes ni links.
    if (!hooked) {
      hooked = true;
      DOMPurify.addHook('uponSanitizeElement', (node, data) => {
        const tag = String(data.tagName).toLowerCase();
        if (!drawing || !DROP_TAGS.has(tag)) return;
        // DOMPurify lo saca él mismo (vale solo para esta llamada: cada sanitize arma su lista de nuevo).
        if (data.allowedTags) data.allowedTags[tag] = false;
        else node.parentNode?.removeChild(node);
      });
      DOMPurify.addHook('afterSanitizeAttributes', (node) => {
        if (!drawing || !(node instanceof Element)) return;
        for (const a of DROP_ATTRS) node.removeAttribute(a);
      });
    }
    mermaid.initialize({
      startOnLoad: false,
      securityLevel: 'strict',
      theme: dark ? 'dark' : 'default',
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      maxTextSize: MERMAID_MAX,
      maxEdges: 500,
      suppressErrorRendering: true,
      fontFamily: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif',
      // El texto de journey va como SVG (por defecto usa HTML embebido).
      journey: { textPlacement: 'tspan' },
      secure: SECURE_KEYS,
    });
    // El tipo, antes de dibujar (los detectores de Mermaid se registran en initialize).
    let type = '';
    try {
      type = mermaid.detectType(text);
    } catch {
      return { error: 'syntax' };
    }
    if (!MERMAID_TYPES.has(type)) return { error: 'unsupported' };
    let svg = '';
    drawing = true;
    try {
      ({ svg } = await mermaid.render(id, text, renderHost()));
    } catch {
      return { error: 'syntax' };
    } finally {
      drawing = false;
    }
    // Un diagrama que usa HTML embebido (foreignObject) perdería el texto al sanearlo: se muestra el código.
    if (/<\s*foreignObject/i.test(svg)) return { error: 'unsupported' };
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
    const size = svgViewBoxSize(`<svg viewBox="${root.getAttribute('viewBox') ?? ''}">`);
    if (!size) return { error: 'syntax' };
    root.setAttribute('width', String(size.width));
    root.setAttribute('height', String(size.height));
    const xml = new XMLSerializer().serializeToString(root);
    if (!mermaidSvgIsSafe(xml)) return { error: 'unsupported' };
    return { image: { url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`, ...size } };
  } catch {
    return { error: 'syntax' };
  } finally {
    drawing = false;
    // Lo que Mermaid deja en el documento mientras dibuja (o si falla).
    document.getElementById(id)?.remove();
    document.getElementById(`d${id}`)?.remove();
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
  const text = source.trim();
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
        note.textContent = result.error === 'unsupported' ? labels.unsupported : labels.error;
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
        note.textContent = result.error === 'unsupported' ? labels.unsupported : labels.error;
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
