'use client';

import { useEffect, useState } from 'react';
import { isMermaidLang, MERMAID_MAX, mermaidSourceIsAllowed, mermaidSvgIsSafe, svgViewBoxSize } from '@/lib/mermaid-safe';

/**
 * Diagramas Mermaid en el cliente (Markdown de Track, el editor de issues y
 * projects, y los bloques de código de Docs). Mermaid y DOMPurify se cargan
 * solo cuando hay un diagrama.
 *
 * Seguridad: Mermaid corre con securityLevel "strict" (sin clics) y sin
 * etiquetas HTML, y las claves que podrían aflojarlo (htmlLabels, themeCSS,
 * themeVariables…) quedan en `secure`, así una directiva %%{init}%% o el
 * front-matter no las cambian. Los nodos con imagen (`A@{ img: … }`) no se
 * dibujan: Mermaid las pediría mientras dibuja. El SVG pasa por DOMPurify sin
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
}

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
  const [theme, setTheme] = useState<DiagramTheme>('light');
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

async function draw(text: string, dark: boolean): Promise<MermaidImage | null> {
  const id = `zs-mermaid-${++seq}`;
  try {
    const [{ default: mermaid }, { default: DOMPurify }] = await Promise.all([import('mermaid'), import('dompurify')]);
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
      secure: SECURE_KEYS,
    });
    const { svg } = await mermaid.render(id, text, renderHost());
    // Un diagrama que usa HTML embebido (foreignObject) perdería el texto al sanearlo: se muestra el código.
    if (/<\s*foreignObject/i.test(svg)) return null;
    const holder = DOMPurify.sanitize(svg, {
      USE_PROFILES: { svg: true, svgFilters: true },
      ADD_TAGS: ['style'],
      FORBID_TAGS: ['foreignObject', 'a', 'image', 'script', 'iframe', 'object', 'embed'],
      FORBID_ATTR: ['href', 'xlink:href'],
      RETURN_DOM: true,
    }) as HTMLElement;
    const root = holder.querySelector('svg');
    if (!root) return null;
    // Tamaño propio (el viewBox): como imagen, un SVG con width="100%" no tiene ancho.
    root.removeAttribute('style');
    root.removeAttribute('width');
    root.removeAttribute('height');
    const size = svgViewBoxSize(`<svg viewBox="${root.getAttribute('viewBox') ?? ''}">`);
    if (!size) return null;
    root.setAttribute('width', String(size.width));
    root.setAttribute('height', String(size.height));
    const xml = new XMLSerializer().serializeToString(root);
    if (!mermaidSvgIsSafe(xml)) return null;
    return { url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`, ...size };
  } catch {
    return null;
  } finally {
    // Lo que Mermaid deja en el documento mientras dibuja (o si falla).
    document.getElementById(id)?.remove();
    document.getElementById(`d${id}`)?.remove();
  }
}

/**
 * El diagrama de `source` como imagen, o null si no se puede (o no se debe) dibujar. `stillWanted`: si cuando le
 * toca el turno ya no hace falta (el texto cambió), no se dibuja.
 */
export function renderMermaid(
  source: string,
  theme: DiagramTheme = currentDiagramTheme(),
  stillWanted: () => boolean = () => true,
): Promise<MermaidImage | null> {
  const text = source.trim();
  if (!text || text.length > MERMAID_MAX || typeof window === 'undefined' || !mermaidSourceIsAllowed(text)) return Promise.resolve(null);
  const key = `${theme}\u0000${text}`;
  const hit = cache.get(key);
  if (hit) return Promise.resolve(hit);
  const run = async () => {
    if (!stillWanted()) return null;
    const again = cache.get(key);
    if (again) return again;
    const image = await draw(text, theme === 'dark');
    if (image) {
      cache.set(key, image);
      if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value as string);
    }
    return image;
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
    box.querySelectorAll(':scope > .zs-mermaid, :scope > .zs-mermaid-error').forEach((n) => n.remove());
    box.dataset.mermaid = 'loading';
    box.dataset.mermaidTheme = theme;
    void renderMermaid(source, theme, () => alive && box.isConnected).then((image) => {
      if (!alive || !box.isConnected) return;
      if (!image) {
        box.dataset.mermaid = 'error';
        const note = document.createElement('p');
        note.className = 'zs-mermaid-error';
        note.textContent = labels.error;
        box.appendChild(note);
        return;
      }
      box.dataset.mermaid = 'ok';
      const fig = document.createElement('figure');
      fig.className = 'zs-mermaid';
      fig.appendChild(mermaidImg(image, labels.alt));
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
    void renderMermaid(source, theme, () => previewKey.get(target) === key && target.isConnected).then((image) => {
      if (!target.isConnected || previewKey.get(target) !== key) return;
      // Mientras se escribe y el texto no dibuja, queda el último diagrama bueno (sin parpadeo); vacío, nada.
      if (!image) {
        if (!source) target.replaceChildren();
        else if (!target.querySelector('img')) {
          const note = document.createElement('p');
          note.className = 'zs-mermaid-error';
          note.textContent = labels.error;
          target.replaceChildren(note);
        }
        return;
      }
      target.replaceChildren(mermaidImg(image, labels.alt));
    });
  }
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(`.${PREVIEW}`))) {
    if (!keep.has(el)) el.remove();
  }
}
