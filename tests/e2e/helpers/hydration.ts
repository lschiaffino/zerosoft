import type { Page } from '@playwright/test';

/**
 * Para cazar un error #418 de hidratación ("HTML": el árbol del servidor no es
 * el del cliente). En producción React no dice dónde fue; lo que sí se ve es
 * lo que hace después: tira los nodos del servidor de ese boundary y pone los
 * que armó el cliente. Esto registra, desde antes de que corra React, cada
 * tanda de nodos sacados del DOM en los primeros segundos de cada documento,
 * con lo que entró en el mismo lugar, y lo resume en el mensaje del error.
 *
 *   await recordHydration(page);
 *   page.on('pageerror', (err) => errors.push(withHydrationReport(page, errors, `pageerror: ${err.message}`)));
 *
 * Entre las tandas también aparece el esqueleto de carga que React cambia por
 * el contenido al terminar el streaming: es normal. La que importa es la que
 * saca contenido de verdad y pone otro parecido pero distinto.
 */
export async function recordHydration(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __zsHydration?: () => unknown; __zsFrontier?: () => string[] };
    if (w.__zsHydration) return;
    const t0 = performance.now();
    type Entry = { at: number; parent: string; removed: string[]; added: string[] };
    const log: Entry[] = [];
    const frontiers: string[] = [];
    // Lo de head al final: React 19 no le pone fiber a meta, title ni link (los hoistables), así que ahí
    // siempre sale "[-]" y, primero en la lista, tapaba lo de body (CI 2026-12-10: solo se veía head).
    const headLine = (l: string) => l.startsWith('hijos de head');
    w.__zsFrontier = () => [...frontiers.filter((l) => !headLine(l)), ...frontiers.filter(headLine)].slice(0, 24);
    const label = (el: Element) => {
      const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
      const id = el.id ? `#${el.id}` : '';
      const tid = el.getAttribute('data-testid');
      return `${el.tagName.toLowerCase()}${id}${cls.map((c) => `.${c}`).join('')}${tid ? `[${tid}]` : ''}`;
    };
    const skeleton = (root: Element, out: string[], depth = 0) => {
      if (out.length >= 60 || depth > 14) return;
      out.push(`${'  '.repeat(depth)}${label(root)}`);
      for (const child of Array.from(root.children)) skeleton(child, out, depth + 1);
    };
    const path = (el: Node | null) => {
      const parts: string[] = [];
      for (let n = el; n && n.nodeType === 1 && parts.length < 6; n = n.parentNode) parts.unshift(label(n as Element));
      return parts.join(' > ');
    };
    // Segmentos del streaming (<div hidden id="S:n">) y plantillas: los mueve React al revelar, no son el error.
    const streaming = (el: Element) => el.tagName === 'TEMPLATE' || (el.tagName === 'DIV' && (el as HTMLElement).hidden && /^S:/.test(el.id));
    // Hasta dónde llegó React antes de rendirse: al hidratar le pone a cada nodo del servidor su
    // fiber (__reactFiber$…). En lo que saca después del error, el primer nodo sin fiber después
    // del último que lo tiene es donde el árbol del cliente dejó de coincidir.
    const keyed = (n: Node) => Object.keys(n).some((k) => k.startsWith('__reactFiber$'));
    // El cargador de chunks de webpack pone un <script> en head por cada chunk y lo saca al cargar: no
    // es React. Contaban como tandas y llenaban el tope de 30 antes del error (CI 2026-12-11, wa-favorites
    // a 390: solo "script[-]" de head, el observador ya apagado cuando React rehízo el árbol).
    const chunkScript = (n: Node) => n.nodeType === 1 && (n as Element).tagName === 'SCRIPT' && !keyed(n);
    const nodeLabel = (n: Node) =>
      n.nodeType === 1 ? label(n as Element) : n.nodeType === 3 ? `#text(${JSON.stringify((n.textContent ?? '').slice(0, 30))})` : n.nodeType === 8 ? `<!--${(n as Comment).data.slice(0, 12)}-->` : `#${n.nodeType}`;
    const frontier = (root: Element): string[] => {
      const all: Node[] = [];
      const walk = (x: Node) => {
        all.push(x);
        x.childNodes.forEach(walk);
      };
      walk(root);
      let last = -1;
      all.forEach((x, i) => {
        if (keyed(x)) last = i;
      });
      // Sin fiber (nunca se hidrató) o todo con fiber (React desmontó algo normal): nada que decir.
      if (last < 0 || last === all.length - 1) return [];
      const where = (n: Node) => {
        const parts: string[] = [];
        for (let x: Node | null = n; x && x !== root.parentNode && parts.length < 8; x = x.parentNode) parts.unshift(nodeLabel(x));
        return parts.join(' > ');
      };
      const out = [`último hidratado: ${where(all[last])}`];
      for (let i = last + 1; i < Math.min(all.length, last + 5); i++) out.push(`siguiente sin hidratar: ${where(all[i])}`);
      return out;
    };
    const observer = new MutationObserver((batch) => {
      if (performance.now() - t0 > 15_000 || log.length >= 30) {
        observer.disconnect();
        return;
      }
      // Si el error es en la raíz (body o head), cada hijo directo sale entero: con fiber en
      // todo (H), en parte (P) o en nada (-). El primero sin fiber es donde paró React. React
      // los saca de a uno (un registro por nodo): se juntan en una línea por padre.
      const records = batch.filter((r) => !(r.addedNodes.length === 0 && r.removedNodes.length > 0 && Array.from(r.removedNodes).every(chunkScript)));
      if (!records.length) return;
      const rootMarks = new Map<Element, string[]>();
      for (const r of records) {
        for (const n of Array.from(r.removedNodes)) {
          if (n.nodeType !== 1 || streaming(n as Element)) continue;
          const f = frontier(n as Element);
          if (f.length) frontiers.push(...f.map((l) => `${label(n as Element)}: ${l}`));
        }
        const t = r.target as Element;
        if (t !== document.body && t !== document.head) continue;
        for (const n of Array.from(r.removedNodes)) {
          if (n.nodeType === 1 && streaming(n as Element)) continue;
          const all: Node[] = [];
          const walk = (x: Node) => {
            all.push(x);
            x.childNodes.forEach(walk);
          };
          walk(n);
          const k = all.filter(keyed).length;
          if (!rootMarks.has(t)) rootMarks.set(t, []);
          rootMarks.get(t)!.push(`${nodeLabel(n)}[${k === all.length ? 'H' : k ? 'P' : '-'}]`);
        }
      }
      for (const [t, marks] of rootMarks) {
        if (frontiers.length < 40) frontiers.push(`hijos de ${t.tagName.toLowerCase()} que sacó React (H con fiber, P en parte, - sin): ${marks.join(' ')}`);
      }
      const byParent = new Map<Node, { removed: Element[]; added: Element[] }>();
      for (const r of records) {
        const removed = Array.from(r.removedNodes).filter((n): n is Element => n.nodeType === 1 && !streaming(n as Element));
        const added = Array.from(r.addedNodes).filter((n): n is Element => n.nodeType === 1 && !streaming(n as Element));
        if (!removed.length && !added.length) continue;
        let b = byParent.get(r.target);
        if (!b) byParent.set(r.target, (b = { removed: [], added: [] }));
        b.removed.push(...removed);
        b.added.push(...added);
      }
      for (const [parent, b] of byParent) {
        if (!b.removed.length) continue;
        const removed: string[] = [];
        const added: string[] = [];
        for (const el of b.removed) skeleton(el, removed);
        for (const el of b.added) skeleton(el, added);
        log.push({ at: Math.round(performance.now() - t0), parent: path(parent), removed, added });
      }
    });
    observer.observe(document, { childList: true, subtree: true });
    w.__zsHydration = () => log;
  });
}

type Entry = { at: number; parent: string; removed: string[]; added: string[] };

/** Lo que cambió entre lo sacado y lo puesto, sin lo que coincide al principio y al final. */
function core(a: string[], b: string[]): { from: number; removed: string[]; added: string[] } {
  let s = 0;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  let e = 0;
  while (e < a.length - s && e < b.length - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  return { from: s, removed: a.slice(s, a.length - e), added: b.slice(s, b.length - e) };
}

/** El resumen de las tandas registradas en el documento actual (vacío si no hay nada). */
export async function hydrationReport(page: Page): Promise<string> {
  const log = (await page.evaluate(() => (window as unknown as { __zsHydration?: () => unknown }).__zsHydration?.() ?? []).catch(() => [])) as Entry[];
  const frontier = (await page.evaluate(() => (window as unknown as { __zsFrontier?: () => string[] }).__zsFrontier?.() ?? []).catch(() => [])) as string[];
  if (!log.length && !frontier.length) return '';
  // Las tandas más grandes primero: el boundary que React rehízo saca bastante.
  const top = [...log].sort((x, y) => y.removed.length - x.removed.length).slice(0, 3);
  const lines = ['', '--- hidratación: nodos que React sacó y puso (instrumento de tests/e2e/helpers/hydration.ts) ---'];
  for (const e of top) {
    const c = core(e.removed, e.added);
    lines.push(`@${e.at}ms en ${e.parent}: sacó ${e.removed.length}, puso ${e.added.length}; difieren desde la línea ${c.from}:`);
    lines.push(...c.removed.slice(0, 14).map((l) => `  - ${l}`));
    lines.push(...c.added.slice(0, 14).map((l) => `  + ${l}`));
  }
  if (frontier.length) lines.push('--- dónde dejó de coincidir (nodos del servidor que React alcanzó a hidratar) ---', ...frontier);
  return lines.join('\n');
}

/**
 * Para el handler de pageerror: devuelve el mensaje y, si es un #418, le suma
 * el resumen apenas lo tiene (en el mismo lugar del arreglo de errores).
 */
export function withHydrationReport(page: Page, errors: string[], message: string): string {
  if (/#418|#423|Hydration/i.test(message)) {
    const at = errors.length;
    void hydrationReport(page).then((report) => {
      if (report && errors[at] === message) errors[at] = `${message}${report}`;
    });
  }
  return message;
}
