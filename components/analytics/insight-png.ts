/**
 * Exportar un insight como PNG (como "Export as PNG" de PostHog), sin
 * dependencias: el resultado se clona con sus estilos ya calculados, se mete
 * en un SVG (foreignObject) y se dibuja en un canvas al doble de resolución.
 * Las fuentes web no viajan dentro de la imagen: se usa la familia de respaldo.
 */

/** Ancho y alto máximos del PNG en píxeles (canvas grandes fallan en Safari). */
export const PNG_MAX_SIDE = 8000;

/** Nombre de archivo a partir del nombre del insight. */
export function pngFileName(name: string): string {
  return `${name.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'insight'}.png`;
}

/** Escala del canvas: 2x (pantallas retina) salvo que el lado mayor pase el tope. */
export function pngScale(width: number, height: number, wanted = 2): number {
  const side = Math.max(width, height, 1);
  return Math.max(0.1, Math.min(wanted, PNG_MAX_SIDE / side));
}

/** Propiedades que no hacen falta en la copia (y algunas rompen el foreignObject). */
const SKIP = /^(transition|animation|cursor|pointer-events|will-change|user-select|-webkit-user-select|caret-color|scroll-|overscroll-|content-visibility)/;
function isScroller(cs: CSSStyleDeclaration): boolean {
  return /(auto|scroll)/.test(cs.overflowX) || /(auto|scroll)/.test(cs.overflowY);
}

/**
 * Copia los estilos calculados (la imagen no tiene hojas de estilo). Lo que
 * tenía scroll se abre entero: anota cuánto ancho le falta a cada caja para
 * que `widen` agrande también sus contenedores.
 */
function copyStyles(from: Element, to: Element, grow: Map<HTMLElement, number>): void {
  const cs = getComputedStyle(from);
  const el = to as HTMLElement | SVGElement;
  if (!el.style) return;
  for (let i = 0; i < cs.length; i++) {
    const prop = cs[i];
    if (SKIP.test(prop)) continue;
    el.style.setProperty(prop, cs.getPropertyValue(prop), cs.getPropertyPriority(prop));
  }
  if (from instanceof HTMLElement && to instanceof HTMLElement) {
    // Sin las clases, la copia se mide igual en la página que dentro de la imagen.
    to.removeAttribute('class');
    if (isScroller(cs)) {
      to.style.setProperty('overflow', 'visible');
      to.style.setProperty('max-height', 'none');
      to.style.setProperty('height', 'auto');
      const delta = from.scrollWidth - from.clientWidth;
      if (delta > 1) grow.set(to, Math.max(grow.get(to) ?? 0, delta));
    }
  }
  const a = from.children;
  const b = to.children;
  for (let i = 0; i < a.length && i < b.length; i++) copyStyles(a[i], b[i], grow);
}

/** Agranda cada caja abierta y sus contenedores hasta la raíz; devuelve cuánto creció la raíz. */
function widen(root: HTMLElement, grow: Map<HTMLElement, number>): number {
  const byBox = new Map<HTMLElement, number>();
  for (const [box, delta] of grow) {
    for (let el: HTMLElement | null = box; el; el = el === root ? null : el.parentElement) {
      byBox.set(el, Math.max(byBox.get(el) ?? 0, delta));
    }
  }
  for (const [el, delta] of byBox) {
    const w = parseFloat(el.style.width);
    if (Number.isFinite(w)) el.style.width = `${w + delta}px`;
    el.style.maxWidth = 'none';
    if (el !== root) el.style.height = 'auto';
  }
  return byBox.get(root) ?? 0;
}

/** El valor de los campos se copia como atributo: XMLSerializer no lo lleva. */
function copyFormValues(from: Element, to: Element): void {
  const a = from.querySelectorAll('input, select, textarea');
  const b = to.querySelectorAll('input, select, textarea');
  a.forEach((el, i) => {
    const c = b[i];
    if (!c) return;
    if (el instanceof HTMLInputElement) {
      c.setAttribute('value', el.value);
      if (el.checked) c.setAttribute('checked', '');
    } else if (el instanceof HTMLTextAreaElement) c.textContent = el.value;
    else if (el instanceof HTMLSelectElement) {
      const opts = c.querySelectorAll('option');
      opts.forEach((o, j) => (j === el.selectedIndex ? o.setAttribute('selected', '') : o.removeAttribute('selected')));
    }
  });
}

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error('font'));
    r.readAsDataURL(b);
  });
}

let fontCache: Promise<string> | null = null;

/**
 * Las @font-face de la página con las fuentes adentro (data URLs): una imagen
 * SVG no puede pedir archivos, y sin esto el texto sale con otra fuente y cambia
 * de ancho. Si algo falla, sin fuentes (queda la de respaldo).
 */
function embeddedFonts(): Promise<string> {
  if (fontCache) return fontCache;
  fontCache = (async () => {
    const rules: CSSFontFaceRule[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
      let list: CSSRuleList;
      try {
        list = sheet.cssRules;
      } catch {
        continue;
      }
      for (const r of Array.from(list)) if (r instanceof CSSFontFaceRule) rules.push(r);
    }
    const out = await Promise.all(
      rules.slice(0, 40).map(async (r) => {
        let css = r.cssText;
        const base = r.parentStyleSheet?.href ?? location.href;
        const urls = [...css.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map((m) => m[1]).filter((u) => !u.startsWith('data:'));
        for (const u of urls) {
          try {
            const abs = new URL(u, base);
            if (abs.origin !== location.origin) return '';
            const res = await fetch(abs.href);
            if (!res.ok) return '';
            css = css.split(u).join(await blobToDataUrl(await res.blob()));
          } catch {
            return '';
          }
        }
        return css;
      }),
    );
    return out.filter(Boolean).join('\n');
  })().catch(() => '');
  return fontCache;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('png_render'));
    img.src = src;
  });
}

const PAD = 16;

/**
 * El nodo como PNG. `title` va arriba, con el mismo color de texto del nodo.
 * `exclude` saca de la copia lo que no es parte del gráfico (botones, avisos).
 */
export async function nodeToPng(node: HTMLElement, opts: { title?: string; exclude?: string } = {}): Promise<Blob> {
  const base = Math.ceil(node.getBoundingClientRect().width);
  const cs = getComputedStyle(node);
  let bg = cs.backgroundColor;
  // Fondo transparente: el de la página (modo claro u oscuro).
  if (!bg || bg === 'transparent' || bg === 'rgba(0, 0, 0, 0)') bg = getComputedStyle(document.body).backgroundColor || '#ffffff';

  const clone = node.cloneNode(true) as HTMLElement;
  const grow = new Map<HTMLElement, number>();
  copyStyles(node, clone, grow);
  copyFormValues(node, clone);
  clone.style.width = `${base}px`;
  const width = Math.min(PNG_MAX_SIDE / 2, base + widen(clone, grow));
  if (opts.exclude) clone.querySelectorAll(opts.exclude).forEach((el) => el.remove());
  clone.style.margin = '0';
  clone.style.width = `${width}px`;
  clone.style.height = 'auto';
  clone.style.minHeight = '0';
  clone.style.maxHeight = 'none';
  clone.style.maxWidth = 'none';
  clone.style.overflow = 'visible';
  clone.style.boxSizing = 'border-box';
  clone.style.backgroundColor = bg;

  const outW = width + PAD * 2;
  const wrap = document.createElement('div');
  wrap.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  wrap.style.cssText = `box-sizing:border-box;width:${outW}px;padding:${PAD}px;background:${bg};color:${cs.color};font-family:${cs.fontFamily}`;
  if (opts.title) {
    const h = document.createElement('div');
    h.textContent = opts.title;
    h.style.cssText = `font-size:18px;font-weight:600;line-height:1.3;margin:0 0 12px;color:${cs.color};font-family:${cs.fontFamily};overflow-wrap:anywhere`;
    wrap.appendChild(h);
  }
  wrap.appendChild(clone);

  // Alto real: se mide la copia fuera de pantalla, con los estilos ya puestos.
  const probe = document.createElement('div');
  probe.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none';
  probe.appendChild(wrap);
  document.body.appendChild(probe);
  const outH = Math.min(PNG_MAX_SIDE, Math.ceil(wrap.getBoundingClientRect().height));
  probe.remove();

  const fonts = await embeddedFonts();
  const style = fonts ? `<style>${fonts.replace(/</g, '\\3c ')}</style>` : '';
  const xml = new XMLSerializer().serializeToString(wrap);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}" viewBox="0 0 ${outW} ${outH}">${style}<foreignObject x="0" y="0" width="100%" height="100%">${xml}</foreignObject></svg>`;
  const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
  // Las fuentes de la imagen tardan un instante más en aplicarse en algunos navegadores.
  await img.decode?.().catch(() => undefined);

  const scale = pngScale(outW, outH);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(outW * scale));
  canvas.height = Math.max(1, Math.round(outH * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('png_render');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.scale(scale, scale);
  ctx.drawImage(img, 0, 0, outW, outH);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png_render'))), 'image/png'));
}

/** Descarga el PNG con el nombre del insight. */
export async function downloadPng(node: HTMLElement, name: string, title?: string): Promise<void> {
  const blob = await nodeToPng(node, { title, exclude: '[data-png-skip]' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = pngFileName(name);
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
