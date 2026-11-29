'use client';

import { MERMAID_MAX, mermaidSvgIsSafe, svgViewBoxSize } from '@/lib/mermaid-safe';

/**
 * Diagramas Mermaid en el cliente (Markdown de Track, el editor de issues y
 * projects, y los bloques de código de Docs). Mermaid y DOMPurify se cargan
 * solo cuando hay un diagrama.
 *
 * Seguridad: Mermaid corre con securityLevel "strict" (sin HTML en las
 * etiquetas ni clics), el SVG pasa por DOMPurify sin foreignObject, links ni
 * imágenes, se revisa otra vez como texto (lib/mermaid-safe) y se muestra
 * como `<img>`: un SVG cargado como imagen no corre scripts ni pide recursos.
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

const cache = new Map<string, Promise<MermaidImage | null>>();
// Mermaid no admite dos render a la vez: van en fila.
let queue: Promise<unknown> = Promise.resolve();
let seq = 0;

function prefersDark(): boolean {
  const t = document.documentElement.dataset.theme;
  if (t === 'dark') return true;
  if (t === 'light') return false;
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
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
    });
    const { svg } = await mermaid.render(id, text);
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

/** El diagrama de `source` como imagen (cacheado por texto y tema), o null si no se puede dibujar. */
export function renderMermaid(source: string): Promise<MermaidImage | null> {
  const text = source.trim();
  if (!text || text.length > MERMAID_MAX || typeof window === 'undefined') return Promise.resolve(null);
  const dark = prefersDark();
  const key = `${dark ? 'd' : 'l'}\u0000${text}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = queue.then(
      () => draw(text, dark),
      () => draw(text, dark),
    );
    queue = hit;
    cache.set(key, hit);
    if (cache.size > 100) cache.delete(cache.keys().next().value as string);
  }
  return hit;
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
  img.setAttribute('data-testid', 'mermaid-diagram');
  return img;
}

/**
 * Markdown ya renderizado (MarkdownView): cada `.track-mermaid` (un bloque
 * ```mermaid) muestra su diagrama arriba del código; si no se puede dibujar,
 * queda el código con un aviso.
 */
export function hydrateMarkdownMermaid(root: HTMLElement, labels: MermaidLabels): () => void {
  let alive = true;
  const boxes = Array.from(root.querySelectorAll<HTMLElement>('.track-mermaid:not([data-mermaid])'));
  for (const box of boxes) {
    const source = box.querySelector('code')?.textContent ?? '';
    box.dataset.mermaid = 'loading';
    void renderMermaid(source).then((image) => {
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
    for (const box of boxes) if (box.dataset.mermaid === 'loading') delete box.dataset.mermaid;
  };
}

const PREVIEW = 'rt-mermaid-preview';
const previewSource = new WeakMap<HTMLElement, string>();

/**
 * Editor (RichEditor): debajo de cada bloque ```mermaid va una vista del
 * diagrama que no se edita ni se guarda (`data-rt-skip`, lib/track-richtext).
 * Se llama al cargar y después de escribir; quita las vistas que quedaron
 * sueltas.
 */
export function syncEditorMermaid(root: HTMLElement, labels: MermaidLabels): void {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('pre[data-lang]')).filter((pre) => pre.dataset.lang?.toLowerCase() === 'mermaid');
  const keep = new Set<HTMLElement>();
  for (const pre of blocks) {
    const source = (pre.textContent ?? '').replace(/​/g, '').trim();
    let preview = pre.nextElementSibling as HTMLElement | null;
    if (!preview?.classList.contains(PREVIEW)) {
      preview = document.createElement('div');
      preview.className = PREVIEW;
      preview.contentEditable = 'false';
      preview.setAttribute('data-rt-skip', '');
      pre.after(preview);
    }
    keep.add(preview);
    if (previewSource.get(preview) === source) continue;
    previewSource.set(preview, source);
    const target = preview;
    void renderMermaid(source).then((image) => {
      if (!target.isConnected || previewSource.get(target) !== source) return;
      target.replaceChildren();
      if (!image) {
        if (!source) return;
        const note = document.createElement('p');
        note.className = 'zs-mermaid-error';
        note.textContent = labels.error;
        target.appendChild(note);
        return;
      }
      target.appendChild(mermaidImg(image, labels.alt));
    });
  }
  for (const el of Array.from(root.querySelectorAll<HTMLElement>(`.${PREVIEW}`))) {
    if (!keep.has(el)) el.remove();
  }
}
