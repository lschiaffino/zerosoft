import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, setTheme, settle } from './responsive-audit';
import { recordHydration, withHydrationReport } from './helpers/hydration';

/**
 * TEMPORAL (sonda del #418 de hiring-looks, se saca antes de mergear): el recorrido de hiring-looks
 * varias veces, con una sonda que en el momento del desajuste guarda el fiber exacto (ruta del
 * árbol del cliente y los hijos del servidor en ese lugar).
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);
const ROUNDS = 5;

async function fiberProbe(page: Page) {
  await page.addInitScript(() => {
    type Fiber = { tag: number; type: unknown; stateNode: unknown; return: Fiber | null; child: Fiber | null; sibling: Fiber | null; pendingProps: unknown };
    const w = window as unknown as { __zsFiber?: string[] };
    if (w.__zsFiber) return;
    const out: string[] = [];
    w.__zsFiber = out;
    const t0 = performance.now();
    const keyed = (n: Node) => Object.keys(n).some((k) => k.startsWith('__reactFiber$'));
    const nodeLabel = (n: Node) => {
      if (n.nodeType === 3) return `#text(${JSON.stringify((n.textContent ?? '').slice(0, 30))})`;
      if (n.nodeType === 8) return `<!--${(n as Comment).data.slice(0, 12)}-->`;
      if (n.nodeType !== 1) return `#${n.nodeType}`;
      const el = n as Element;
      const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 2) : [];
      return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${cls.map((c) => `.${c}`).join('')}`;
    };
    const fiberLabel = (f: Fiber) => {
      const t = f.type as { displayName?: string; name?: string; render?: { name?: string }; $$typeof?: symbol } | string | null;
      const props = (f.pendingProps ?? {}) as Record<string, unknown>;
      if (typeof t === 'string') {
        const cls = typeof props.className === 'string' ? props.className.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((c) => `.${c}`).join('') : '';
        return `${t}${cls}`;
      }
      if (f.tag === 6) return `#text(${JSON.stringify(String(f.pendingProps ?? '').slice(0, 30))})`;
      if (f.tag === 13) return 'Suspense';
      if (f.tag === 3) return 'Root';
      const name = t ? (t.displayName ?? t.name ?? t.render?.name ?? (t.$$typeof ? String(t.$$typeof) : '')) : '';
      return `${name || '?'}<${f.tag}>`;
    };
    const describe = (captured: { source?: Fiber | null; stack?: string }, msg: string) => {
      out.push(`fiber del desajuste @${Math.round(performance.now() - t0)}ms, readyState ${document.readyState}: ${msg.slice(0, 160)}`);
      const fiber = captured.source ?? null;
      if (fiber) {
        const chain: string[] = [];
        for (let f: Fiber | null = fiber; f && chain.length < 45; f = f.return) chain.push(fiberLabel(f));
        out.push(`ruta (fiber → raíz): ${chain.join(' < ')}`);
        const props = (fiber.pendingProps ?? {}) as Record<string, unknown>;
        out.push(`el fiber: ${fiberLabel(fiber)} tag ${fiber.tag}, props ${typeof props === 'object' ? Object.keys(props).slice(0, 14).join(',') : typeof props}`);
        let host: Fiber | null = fiber.return;
        while (host && !(host.stateNode instanceof Node)) host = host.return;
        const parent = host?.stateNode as Node | undefined;
        if (host && parent) {
          out.push(`hijos en el DOM de ${fiberLabel(host)} (H hidratado): ${Array.from(parent.childNodes).slice(0, 30).map((n) => `${nodeLabel(n)}[${keyed(n) ? 'H' : '-'}]`).join(' ')}`);
          const tree: string[] = [];
          const walk = (f: Fiber | null, depth: number) => {
            for (let c = f; c && tree.length < 40; c = c.sibling) {
              tree.push(`${'  '.repeat(depth)}${fiberLabel(c)}${c.stateNode instanceof Node ? ` → ${nodeLabel(c.stateNode)}` : ''}${c === fiber ? '   <== ACÁ' : ''}`);
              if (typeof c.type !== 'string' && c.tag !== 6) walk(c.child, depth + 1);
            }
          };
          walk(host.child, 0);
          out.push('árbol del cliente bajo ese padre:', ...tree);
        }
      }
      if (captured.stack) out.push(`componentStack: ${captured.stack.trim().split('\n').slice(0, 30).map((l) => l.trim()).join(' | ')}`);
    };
    const set = WeakMap.prototype.set;
    WeakMap.prototype.set = function (this: WeakMap<object, unknown>, k: object, v: unknown) {
      try {
        if (out.length < 200 && k instanceof Error && /#418|#419|#423|Hydration failed/.test(k.message) && v && typeof v === 'object' && 'source' in v && 'stack' in v) {
          describe(v as { source?: Fiber | null; stack?: string }, k.message);
        }
      } catch (e) {
        out.push(`sonda: ${String(e)}`);
      }
      return set.call(this, k, v) as WeakMap<object, unknown>;
    };
  });
}

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()}`).toBe(true);
  return (await r.json()) as T;
}

async function seed(request: APIRequestContext) {
  const { job } = await ok<{ job: { id: string; slug: string } }>(request.post('/api/hiring/jobs', { data: { title: `Senior Customer Experience Operations Specialist ${uid()}`, template: 'customer-support' } }));
  await ok(request.patch(`/api/hiring/jobs/${job.id}`, { data: { status: 'published', department: 'Customer Experience and Operations', location: 'Buenos Aires, Argentina' } }));
  const manual = await ok<{ candidateId: string; applicationId: string }>(request.post('/api/hiring/applications', { data: { jobId: job.id, name: `Looks Candidate ${uid()}`, email: `looks-${uid()}@example.com`, tags: ['priority', 'night-shift'] } }));
  return { job: job.id, candidate: manual.candidateId, app: manual.applicationId };
}

test('sonda #418: Hiring en los cinco aspectos, varias vueltas', async ({ browser, request, baseURL }) => {
  test.setTimeout(3_300_000);
  const s = await seed(request);
  const pages: Array<{ url: string; tab?: string }> = [
    { url: '/en/app/hiring' },
    { url: '/en/app/hiring/jobs' },
    { url: `/en/app/hiring/jobs/${s.job}` },
    ...['details', 'stages'].map((tab) => ({ url: `/en/app/hiring/jobs/${s.job}/edit?tab=${tab}` })),
    { url: '/en/app/hiring/candidates' },
    ...['timeline', 'resume', 'scorecards', 'interviews', 'offers'].map((tab) => ({ url: `/en/app/hiring/candidates/${s.candidate}?app=${s.app}`, tab })),
    { url: '/en/app/hiring/reports' },
    { url: '/en/app/hiring/templates' },
    { url: '/en/app/hiring/settings' },
  ];
  const combos = [
    { look: 'current' as const, theme: 'light' as const, phone: false },
    { look: 'current' as const, theme: 'dark' as const, phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
  ];
  const errors: string[] = [];
  let loads = 0;
  try {
    for (let round = 0; round < ROUNDS; round++) {
      for (const { look, theme, phone } of combos) {
        await ok(request.put('/api/profile/look', { data: { look } }));
        const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
        await setTheme(ctx, baseURL!, theme);
        const page = await ctx.newPage();
        await recordHydration(page);
        await fiberProbe(page);
        page.on('pageerror', (e) => {
          if (!/#418|#423|Hydration/i.test(e.message)) return;
          const at = errors.length;
          const head = `round ${round} ${look} ${theme} ${phone ? 390 : 1280} ${page.url()} pageerror ${e.message.slice(0, 120)}`;
          errors.push(withHydrationReport(page, errors, head));
          void page
            .evaluate(() => (window as unknown as { __zsFiber?: string[] }).__zsFiber ?? [])
            .then((lines) => {
              errors[at] = `${errors[at]}\n--- sonda de fiber ---\n${lines.join('\n')}`;
            })
            .catch(() => {});
        });
        for (const { url, tab } of pages) {
          await page.goto(url, { waitUntil: 'domcontentloaded' });
          loads++;
          await settle(page);
          if (tab) {
            await page.locator(`[data-profile-tab="${tab}"]`).click();
            await settle(page);
          }
        }
        await ctx.close();
      }
      console.log(`vuelta ${round}: ${loads} cargas, ${errors.length} errores de hidratación`);
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
  }
  console.log(`total: ${loads} cargas, ${errors.length} errores de hidratación\n${errors.join('\n\n')}`);
  expect(errors, errors.join('\n\n')).toEqual([]);
});
