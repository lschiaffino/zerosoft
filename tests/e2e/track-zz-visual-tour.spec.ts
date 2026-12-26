import { expect, test, type Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';
import { e2eDb } from './helpers/db';
import { auditView, setTheme } from './responsive-audit';

// Recorrido visual temporal (no se commitea): capturas de Track en anchos, temas y aspectos.
const ALL_LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'];
const SHARD = Number(process.env.E2E_SHARD || 0);
const LOOKS = process.env.A3_LOOKS ? process.env.A3_LOOKS.split(',') : SHARD ? [ALL_LOOKS[SHARD - 1]] : ALL_LOOKS;
const PAGES = process.env.A3_PAGES ? process.env.A3_PAGES.split(',') : null;
const uid = () => Math.random().toString(36).slice(2, 8);
const day = (o: number) => new Date(Date.now() + o * 86_400_000).toISOString().slice(0, 10);

async function ok<T>(r: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const res = await r;
  expect(res.ok(), `${res.url()} ${res.status()} ${await res.text().catch(() => '')}`).toBe(true);
  return (await res.json()) as T;
}

test.describe.configure({ retries: 0 });
test.use({ actionTimeout: process.env.CI ? 15_000 : 0 });

test('a3 tour', async ({ page, baseURL, context }, testInfo) => {
  test.setTimeout(3_600_000);
  const OUT = path.resolve('tour-shots');
  void testInfo;
  fs.mkdirSync(OUT, { recursive: true });
  await page.route('**/_next/webpack-hmr**', (r) => r.abort());
  const req = page.request;
  await req.post('/api/tours', { data: { kind: 'off', off: true } });
  const team = await ok<{ id: string; slug: string; name: string }>(req.post('/api/track/projects', { data: { name: `Platform and Infrastructure ${uid()}` } }));
  const key = team.slug.toUpperCase();
  const cycle = await ok<{ id: string }>(req.post(`/api/track/projects/${team.id}/cycles`, { data: { name: `Sprint ${uid()}`, startAt: day(-3), endAt: day(10) } }));
  const plan = await ok<{ id: string }>(
    req.post('/api/track/plans', { data: { name: `Relaunch the onboarding flow for enterprise workspaces ${uid()}`, teamIds: [team.id], status: 'in_progress', startDate: day(-2), targetDate: day(30) } }),
  );
  const ini = await ok<{ id: string }>(req.post('/api/track/initiatives', { data: { name: `Grow self-serve revenue across every region in 2027 ${uid()}` } }));
  const issues: { id: string; identifier: string }[] = [];
  const pr = ['urgent', 'high', 'medium', 'low', 'none', 'high', 'medium', 'low'];
  for (let i = 0; i < pr.length; i++) {
    issues.push(
      await ok(
        req.post(`/api/track/projects/${team.id}/issues`, {
          data: {
            title: i % 2 ? `Short ${i}` : `Issue ${i} with a deliberately long title so we can see how truncation behaves in every view ${uid()}`,
            priority: pr[i],
            cycleId: cycle.id,
            planId: plan.id,
            labels: [{ name: `Bug ${i}`, color: '#ef4444' }],
            description: [{ type: 'text', text: 'Some description text for the issue.' }],
          },
        }),
      ),
    );
  }
  await req.put('/api/track/favorites', { data: { kind: 'plan', id: plan.id, favorite: true } });
  await req.put('/api/track/favorites', { data: { kind: 'initiative', id: ini.id, favorite: true } });
  await req.put('/api/track/favorites', { data: { kind: 'issue', id: issues[0].id, favorite: true } });
  const db = e2eDb();
  try {
    const ins = 'INSERT INTO notifications (id, user_id, type, title, body, href, read_at, source_type, source_id, meta, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
    for (let i = 0; i < 4; i++) {
      const is = issues[i];
      await db.execute({
        sql: ins,
        args: [crypto.randomUUID(), 'demo', i % 2 ? 'assigned' : 'mention', i % 2 ? 'assigned' : `Ana mentioned you in ${is.identifier}`, i % 2 ? null : 'Can you take a look at this one before Friday?', `/app/track/issues/${is.id}`, null, 'track_issue', is.id, JSON.stringify({ issueIdentifier: is.identifier, projectName: team.name, actorId: 'a3-actor', actorName: 'Ana Pérez' }), new Date(Date.now() - i * 3_600_000).toISOString()],
      });
    }
  } finally {
    db.close();
  }

  const views: { name: string; url: string }[] = [
    { name: 'inbox', url: '/en/app/track/inbox' },
    { name: 'my-issues', url: '/en/app/track/my-tasks' },
    { name: 'team-list', url: `/en/app/track/team/${key}` },
    { name: 'team-board', url: `/en/app/track/team/${key}?view=board` },
    { name: 'issue', url: `/en/app/track/issues/${issues[0].id}` },
    { name: 'projects', url: '/en/app/track/projects' },
    { name: 'project', url: `/en/app/track/projects/${plan.id}` },
    { name: 'cycles', url: `/en/app/track/cycles?team=${key}` },
    { name: 'cycle', url: `/en/app/track/cycles/${cycle.id}` },
    { name: 'initiatives', url: '/en/app/track/initiatives' },
    { name: 'initiative', url: `/en/app/track/initiatives/${ini.id}` },
    { name: 'settings', url: '/en/app/track/settings' },
    { name: 'triage', url: `/en/app/track/triage?team=${key}` },
    { name: 'roadmap', url: '/en/app/track/roadmap' },
    { name: 'search', url: '/en/app/track/search?q=Issue' },
    { name: 'team-settings', url: `/en/app/track/settings?team=${key}` },
  ].filter((v) => !PAGES || PAGES.includes(v.name));

  const report: string[] = [];
  const t0 = Date.now();
  for (const look of LOOKS) {
    if (Date.now() - t0 > 45 * 60_000) { report.push(`time cap before ${look}`); break; }
    fs.writeFileSync(`${OUT}/report.txt`, report.join('\n'));
    for (let i = 0; i < 60; i++) {
      if (await req.put('/api/profile/look', { data: { look } }).then((r) => r.ok()).catch(() => false)) break;
      await page.waitForTimeout(3_000);
    }
    for (const width of [1280, 390]) {
      for (const theme of ['light', 'dark'] as const) {
        await setTheme(context, baseURL!, theme);
        await page.setViewportSize({ width, height: width === 1280 ? 860 : 844 });
        for (const v of views) {
          const label = `${look}-${theme}-${width}-${v.name}`;
          try {
            // next dev se reinicia solo por memoria: se espera a que vuelva y se reintenta.
            for (let attempt = 0; ; attempt++) {
              try {
                await page.goto(v.url, { waitUntil: 'load', timeout: 180_000 });
                await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(() => null);
                break;
              } catch (e) {
                if (attempt >= 3) throw e;
                for (let i = 0; i < 60; i++) {
                  const up = await req.get('/en', { timeout: 10_000 }).then((r) => r.ok()).catch(() => false);
                  if (up) break;
                  await page.waitForTimeout(3_000);
                }
              }
            }
            await expect(page.locator('.ui-skeleton, .home-skeleton')).toHaveCount(0, { timeout: 60_000 }).catch(() => report.push(`${label}: skeleton still visible`));
            await page.waitForTimeout(800);
            const issuesFound = await auditView(page, { tap: width === 390 }).catch((e) => [{ kind: 'err', what: String(e).slice(0, 100), detail: '' }]);
            const sw = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
            if (issuesFound.length || sw > 1) report.push(`${label}: sw=${sw} ${JSON.stringify(issuesFound).slice(0, 600)}`);
            await page.screenshot({ path: `${OUT}/${label}.jpg`, type: 'jpeg', quality: 70 });
            await overlays(page, v.name, `${OUT}/${label}`, report);
          } catch (e) {
            report.push(`${label}: FAIL ${String(e).slice(0, 200)}`);
          }
        }
      }
    }
  }
  await req.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  fs.writeFileSync(`${OUT}/report.txt`, report.join('\n'));
  // Falla a propósito para que el CI suba test-results/ (las capturas) como artefacto.
  expect(report.length, 'TOUR DONE (intencional)').toBe(-1);
});

async function overlays(page: Page, view: string, base: string, report: string[]) {
  const shot = async (name: string, open: () => Promise<void>) => {
    try {
      await open();
      await page.waitForTimeout(500);
      const sw = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (sw > 1) report.push(`${base}-${name}: sw=${sw}`);
      await page.screenshot({ path: `${base}-${name}.jpg`, type: 'jpeg', quality: 70 });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
    } catch (e) {
      report.push(`${base}-${name}: FAIL ${String(e).slice(0, 160)}`);
      await page.keyboard.press('Escape').catch(() => null);
    }
  };
  if (view === 'team-list') {
    await shot('filter', async () => { await page.getByTestId('track-filter-add').click({ timeout: 10_000 }); await expect(page.getByTestId('track-filter-quick')).toBeVisible(); });
    await shot('display', async () => { await page.getByTestId('track-display').click({ timeout: 10_000 }); await expect(page.getByTestId('track-display-panel')).toBeVisible(); });
    await shot('row-menu', async () => { await page.locator('[data-issue-row]').first().click({ button: 'right', timeout: 10_000 }); await expect(page.getByRole('menu').first()).toBeVisible(); });
  }
  if (view === 'team-list') {
    await shot('quick-create', async () => { await page.locator('body').click({ position: { x: 5, y: 5 }, timeout: 5_000 }).catch(() => null); await page.keyboard.press('c'); await expect(page.getByTestId('track-qc')).toBeVisible(); });
  }
  if (view === 'inbox' || view === 'issue') {
    await shot('cmdk', async () => { await page.keyboard.press('ControlOrMeta+k'); await expect(page.getByRole('dialog').first()).toBeVisible(); });
  }
  if (view === 'team-list') {
    await shot('kbd-help', async () => { await page.locator('body').click({ position: { x: 5, y: 5 }, timeout: 5_000 }).catch(() => null); await page.keyboard.press('Shift+?'); await page.waitForTimeout(400); });
  }
  if (view === 'issue' || view === 'project' || view === 'initiative' || view === 'inbox' || view === 'my-issues') {
    await shot('more', async () => { const b = page.locator('main').getByRole('button', { name: /more|options|actions/i }).first(); await b.click({ timeout: 5_000 }); await expect(page.getByRole('menu').first()).toBeVisible(); });
  }
}
