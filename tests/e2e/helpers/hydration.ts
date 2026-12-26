import type { Locator, Page } from '@playwright/test';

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
    const w = window as unknown as { __zsHydration?: () => unknown; __zsFrontier?: () => string[]; __zsTimeline?: () => string[] };
    if (w.__zsHydration) return;
    const t0 = performance.now();
    type Entry = { at: number; parent: string; removed: string[]; added: string[] };
    const log: Entry[] = [];
    const frontiers: string[] = [];
    const timeline: string[] = [];
    const atError: string[] = [];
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
        // Cronología: también lo que solo entró (un nodo puesto por otro script antes de que React
        // hidrate deja el árbol distinto del HTML sin sacar nada). Sin los chunks de webpack en head.
        const isHeadAsset = (el: Element) => parent === document.head && (el.tagName === 'SCRIPT' || el.tagName === 'LINK');
        const addedShown = b.added.filter((el) => !isHeadAsset(el));
        // Las últimas 40 hasta el error (las primeras son el parser armando la página).
        if (!atError.length && (b.removed.length || addedShown.length)) {
          if (timeline.length >= 40) timeline.shift();
          timeline.push(
            `@${Math.round(performance.now() - t0)}ms ${path(parent)}: -${b.removed.length} +${addedShown.length}` +
              (addedShown.length && !b.removed.length ? ` (${addedShown.slice(0, 4).map(label).join(' ')})` : ''),
          );
        }
        if (!b.removed.length) continue;
        const removed: string[] = [];
        const added: string[] = [];
        for (const el of b.removed) skeleton(el, removed);
        for (const el of b.added) skeleton(el, added);
        log.push({ at: Math.round(performance.now() - t0), parent: path(parent), removed, added });
      }
    });
    observer.observe(document, { childList: true, subtree: true });
    // Cuando React se rinde en la raíz rehace body y head, pero se queda con los <script>, los <style>
    // y los stylesheets del servidor (clearSingleton). Si esos tienen fiber, React pasó por ahí antes
    // de rendirse: el primero sin fiber acota dónde dejó de coincidir (CI 2026-12-16, hiring-looks:
    // todo lo sacado venía sin fiber y no se sabía si había llegado a entrar a body).
    window.addEventListener(
      'error',
      (ev) => {
        try {
          snapshotAtError(ev);
        } catch {
          // El instrumento nunca suma un error propio a la página.
        }
      },
      true,
    );
    function snapshotAtError(ev: ErrorEvent) {
      if (!/#418|#423|Hydration/i.test(String(ev.message ?? (ev.error as Error | undefined)?.message ?? ''))) return;
      if (atError.length) return;
      atError.push(`error @${Math.round(performance.now() - t0)}ms, readyState ${document.readyState}`);
      for (const root of [document.head, document.body]) {
        if (!root) continue;
        const kept = Array.from(root.children)
          .filter((el) => el.tagName !== 'LINK' || (el as HTMLLinkElement).rel === 'stylesheet')
          .slice(0, 30)
          .map((el) => `${label(el)}${el.tagName === 'SCRIPT' && (el as HTMLScriptElement).src ? '(src)' : ''}[${keyed(el) ? 'H' : '-'}]`);
        atError.push(`hijos de ${root.tagName.toLowerCase()} al momento del error (H con fiber): ${kept.join(' ')}`);
      }
      const frame = document.querySelector('.app-frame');
      if (frame) atError.push(`hijos de .app-frame al momento del error: ${Array.from(frame.children).slice(0, 12).map((el) => `${label(el)}[${keyed(el) ? 'H' : '-'}]`).join(' ')}`);
    }
    // El fiber exacto donde React dejó de coincidir, en el momento (antes de que rehaga nada). En
    // producción React no lo dice, pero lo guarda: createCapturedValueAtFiber hace
    // CapturedStacks.set(error, { value, source: fiber, stack }) con el componentStack. Se mira ese
    // WeakMap.set: del fiber sale la ruta del árbol del cliente (tipos y clases) y, del padre en el
    // DOM, sus hijos del servidor con H (ya hidratado) o - (todavía no) (CI 2026-12-24, hiring-looks:
    // body y head rehechos enteros sin ningún nodo de .app-frame hidratado, y no se sabía qué fiber).
    type Fiber = { tag: number; type: unknown; key: string | null; stateNode: unknown; return: Fiber | null; child: Fiber | null; sibling: Fiber | null; pendingProps: Record<string, unknown> | null };
    const atFiber: string[] = [];
    const fiberLabel = (f: Fiber) => {
      const t = f.type as { displayName?: string; name?: string; render?: { name?: string }; $$typeof?: symbol } | string | null;
      const props = f.pendingProps ?? {};
      if (typeof t === 'string') {
        const cls = typeof props.className === 'string' ? props.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((c) => `.${c}`).join('') : '';
        const tid = typeof props['data-testid'] === 'string' ? `[${props['data-testid']}]` : '';
        return `${t}${cls}${tid}`;
      }
      const name = t ? (t.displayName ?? t.name ?? t.render?.name ?? (t.$$typeof ? String(t.$$typeof) : '')) : '';
      const kind = f.tag === 6 ? `#text(${JSON.stringify(String(props ?? '').slice(0, 30))})` : f.tag === 13 ? 'Suspense' : f.tag === 3 ? 'Root' : '';
      return kind || `${name || '?'}<${f.tag}>`;
    };
    const describeCaptured = (captured: { source?: Fiber | null; stack?: string }) => {
      const at = Math.round(performance.now() - t0);
      const fiber = captured.source ?? null;
      atFiber.push(`fiber del desajuste @${at}ms, readyState ${document.readyState}`);
      if (fiber) {
        const chain: string[] = [];
        for (let f: Fiber | null = fiber; f && chain.length < 40; f = f.return) chain.push(fiberLabel(f));
        atFiber.push(`ruta en el cliente (del fiber hacia la raíz): ${chain.join(' < ')}`);
        const props = fiber.pendingProps ?? {};
        atFiber.push(
          `el fiber: ${fiberLabel(fiber)} tag ${fiber.tag}, props ${Object.keys(props).slice(0, 12).join(',')}` +
            (typeof props.children === 'string' ? `, texto ${JSON.stringify(props.children.slice(0, 60))}` : ''),
        );
        // El padre en el DOM: el host más cercano hacia arriba que ya tiene su nodo del servidor.
        let host: Fiber | null = fiber.return;
        while (host && !(host.stateNode instanceof Node)) host = host.return;
        const parentNode = host?.stateNode as Node | undefined;
        if (host && parentNode) {
          const kids = Array.from(parentNode.childNodes)
            .slice(0, 30)
            .map((n) => `${nodeLabel(n)}[${keyed(n) ? 'H' : '-'}]`);
          atFiber.push(`hijos en el DOM de ${fiberLabel(host)} (H ya hidratado): ${kids.join(' ')}`);
          // Lo que el cliente ya puso bajo ese padre antes del fiber que falló.
          const before: string[] = [];
          const walk = (f: Fiber | null, depth: number) => {
            for (let c = f; c && before.length < 30; c = c.sibling) {
              before.push(`${'  '.repeat(depth)}${fiberLabel(c)}${c.stateNode instanceof Node ? `→${nodeLabel(c.stateNode)}` : ''}`);
              if (typeof c.type !== 'string' && c.tag !== 6) walk(c.child, depth + 1);
            }
          };
          walk(host.child, 0);
          atFiber.push('árbol del cliente bajo ese padre (→ el nodo del servidor que tomó):', ...before);
        }
      }
      if (captured.stack) atFiber.push(`componentStack: ${captured.stack.trim().split('\n').slice(0, 25).map((l) => l.trim()).join(' | ')}`);
    };
    const weakSet = WeakMap.prototype.set;
    WeakMap.prototype.set = function (this: WeakMap<object, unknown>, k: object, v: unknown) {
      try {
        if (!atFiber.length && k instanceof Error && /#418|#419|Hydration failed/.test(k.message) && v && typeof v === 'object' && 'source' in v && 'stack' in v) {
          describeCaptured(v as { source?: Fiber | null; stack?: string });
        }
      } catch {
        // El instrumento nunca suma un error propio a la página.
      }
      return weakSet.call(this, k, v) as WeakMap<object, unknown>;
    };
    w.__zsHydration = () => log;
    w.__zsTimeline = () => [...atFiber, ...atError, '--- cronología de tandas (- sacó, + puso) ---', ...timeline];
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
  const timeline = (await page.evaluate(() => (window as unknown as { __zsTimeline?: () => string[] }).__zsTimeline?.() ?? []).catch(() => [])) as string[];
  if (timeline.length) lines.push('--- lo que React se quedó del servidor y la cronología ---', ...timeline);
  return lines.join('\n');
}

/**
 * Para el handler de pageerror: devuelve el mensaje y, si es un #418, le suma
 * el resumen apenas lo tiene (en el mismo lugar del arreglo de errores).
 */
/**
 * Espera a que React haya hidratado este elemento (le puso sus props, con los
 * handlers). Antes de eso el HTML del servidor ya se ve y se puede enfocar,
 * pero un Enter o un clic no hace nada: se pierde. Es la señal que hay que
 * esperar antes de usar el teclado sobre un control recién cargado
 * (crm-advanced-filters a 390 en CI, 2026-12-16: Enter sobre el botón antes de
 * hidratar y el panel nunca abrió, en los dos intentos).
 */
export async function waitForHydrated(locator: Locator): Promise<void> {
  await locator.waitFor();
  await locator.evaluate(
    (el) =>
      new Promise<void>((resolve) => {
        const ready = () => Object.keys(el).some((k) => k.startsWith('__reactProps$'));
        const tick = () => (ready() ? resolve() : requestAnimationFrame(tick));
        tick();
      }),
  );
}

export function withHydrationReport(page: Page, errors: string[], message: string): string {
  if (/#418|#423|Hydration/i.test(message)) {
    const at = errors.length;
    void hydrationReport(page).then((report) => {
      if (report && errors[at] === message) errors[at] = `${message}${report}`;
    });
  }
  return message;
}
