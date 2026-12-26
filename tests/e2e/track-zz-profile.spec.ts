import { expect, test } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

/** Temporal (no se commitea): perfil del recálculo de estilo en una lista de 300 filas, por selector. */

const uid = () => Math.random().toString(36).slice(2, 8);
const OUT = 'e2e-results/profile.json';

test('perfil: recalc style por cambio en una lista de 300 filas', async ({ page, request }) => {
  test.setTimeout(1_500_000);
  const tag = uid();
  const team = (await (await request.post('/api/track/projects', { data: { name: `Perf ${tag}` } })).json()) as { id: string };
  for (let i = 0; i < 300; i += 10) {
    await Promise.all(
      Array.from({ length: 10 }, (_, k) =>
        request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Perf ${tag} ${i + k}`, ...(k % 3 === 0 ? { dueDate: '2027-02-01' } : {}) } }),
      ),
    );
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`/en/app/track/issues?q=${tag}`, { waitUntil: 'networkidle' });
  const rows = page.locator('.track-table tbody tr[data-issue-row]');
  await expect(rows.first()).toBeVisible();
  let last = -1;
  for (let i = 0; i < 40; i++) {
    const n = await rows.count();
    if (n >= 300 || (n === last && i > 6)) break;
    last = n;
    await rows.last().scrollIntoViewIfNeeded();
    await page.mouse.wheel(0, 4000);
    await page.waitForTimeout(1500);
  }
  const count = await rows.count();
  const nodes = await page.evaluate(() => document.querySelectorAll('*').length);

  const cdp = await page.context().newCDPSession(page);
  const events: Array<{ name: string; dur?: number; args?: Record<string, unknown> }> = [];
  cdp.on('Tracing.dataCollected', (d) => events.push(...(d.value as typeof events)));
  const run = async (rounds: number) => {
    events.length = 0;
    await cdp.send('Tracing.start', {
      transferMode: 'ReportEvents',
      traceConfig: { includedCategories: ['devtools.timeline', 'blink', 'disabled-by-default-blink.debug', 'disabled-by-default-devtools.timeline'] },
    });
    const ms = await page.evaluate((r) => {
      const trs = Array.from(document.querySelectorAll<HTMLElement>('.track-table tbody tr[data-issue-row]'));
      const t0 = performance.now();
      for (let i = 0; i < r; i++) {
        const cell = trs[(i * 7) % trs.length].querySelector('td:nth-child(2)') ?? trs[(i * 7) % trs.length];
        const s = document.createElement('span');
        s.className = 'zz-probe';
        cell.appendChild(s);
        void getComputedStyle(trs[0]).color;
        s.remove();
        void getComputedStyle(trs[0]).color;
      }
      return performance.now() - t0;
    }, rounds);
    const done = new Promise<void>((res) => cdp.once('Tracing.tracingComplete', () => res()));
    await cdp.send('Tracing.end');
    await done;
    let recalc = 0;
    let recalcN = 0;
    const sel = new Map<string, { elapsed: number; attempts: number; matches: number; fastReject: number }>();
    for (const e of events) {
      if (e.name === 'UpdateLayoutTree' || e.name === 'RecalcStyle' || e.name === 'Document::updateStyle') {
        if (e.name === 'UpdateLayoutTree') {
          recalc += e.dur ?? 0;
          recalcN++;
        }
      }
      if (e.name === 'SelectorStats') {
        const st = (e.args?.selector_stats as { selector_timings?: Array<Record<string, unknown>> } | undefined)?.selector_timings ?? [];
        for (const t of st) {
          const k = String(t.selector);
          const cur = sel.get(k) ?? { elapsed: 0, attempts: 0, matches: 0, fastReject: 0 };
          cur.elapsed += Number(t['elapsed (us)'] ?? 0);
          cur.attempts += Number(t.match_attempts ?? 0);
          cur.matches += Number(t.match_count ?? 0);
          cur.fastReject += Number(t.fast_reject_count ?? 0);
          sel.set(k, cur);
        }
      }
    }
    const top = [...sel.entries()].sort((a, b) => b[1].elapsed - a[1].elapsed).slice(0, 40);
    const selTotal = [...sel.values()].reduce((a, b) => a + b.elapsed, 0);
    return { rounds, wallMs: ms, recalcMs: recalc / 1000, recalcN, perChangeMs: recalc / 1000 / (rounds * 2), selTotalMs: selTotal / 1000, top };
  };
  await run(10);
  const a = await run(100);
  const b = await run(100);
  const drop = (subs: string[]) =>
    page.evaluate((list) => {
      const gone: string[] = [];
      for (const sheet of Array.from(document.styleSheets)) {
        let rules: CSSRuleList;
        try {
          rules = sheet.cssRules;
        } catch {
          continue;
        }
        const walk = (owner: CSSStyleSheet | CSSGroupingRule, rl: CSSRuleList) => {
          for (let k = rl.length - 1; k >= 0; k--) {
            const r = rl[k];
            if (r instanceof CSSStyleRule) {
              if (list.some((x) => r.selectorText.includes(x))) {
                gone.push(r.selectorText);
                owner.deleteRule(k);
              }
            } else if ('cssRules' in r) walk(r as CSSGroupingRule, (r as CSSGroupingRule).cssRules);
          }
        };
        walk(sheet, rules);
      }
      return gone;
    }, subs);
  const slim = (r: Awaited<ReturnType<typeof run>>) => ({ recalcMs: r.recalcMs, perChangeMs: r.perChangeMs, selTotalMs: r.selTotalMs, top: r.top.slice(0, 6) });
  const variants: Array<Record<string, unknown>> = [];
  for (const [name, subs] of [
    ['track-only', ['.track-page:has(.track-bulk-bar)', 'body:has(.track-bulk-bar)']],
    ['plus-body-fl-root', ['body:has(.bp-root)', 'body:has(.wl-page)']],
    ['plus-html-app-frame', ['html:has(.app-frame)']],
    ['plus-every-has', [':has(']],
  ] as Array<[string, string[]]>) {
    const gone = await drop(subs);
    variants.push({ name, gone: gone.length, goneSample: gone.slice(0, 8), r1: slim(await run(100)), r2: slim(await run(100)) });
  }
  const hasRules = variants;
  writeFileSync(OUT, JSON.stringify({ count, nodes, a, b, hasRules }, null, 1));
  expect(count).toBeGreaterThan(0);
});
