import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { PHONE, setTheme } from './responsive-audit';

/**
 * Track: avisos de vencimiento (lib/track-due-notices.ts). Un issue asignado
 * y vencido hace tres días recibe, con el tick horario, el aviso "vencido" en
 * la bandeja (data-reason="overdue"); en Ajustes › Avisos se apagan y se
 * prenden. Se mira en los cinco aspectos, claro y oscuro, a 390 y 1280: sin
 * scroll lateral y con la fila o la casilla entera en pantalla. Corre como
 * otra persona (cookie zs_e2e_as): las preferencias y el aspecto son de la
 * cuenta y no se cruzan con las demás pruebas. Tres días atrás cae en
 * "vencido" en cualquier zona horaria y a cualquier hora.
 */

const WHO = 'track-due-notices@e2e.zerosoft.test';
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const CRON = { authorization: 'Bearer e2e-cron' };

async function persona(browser: Browser, baseURL: string, opts: { phone?: boolean; theme?: 'light' | 'dark' } = {}) {
  const ctx = await browser.newContext({
    baseURL,
    viewport: opts.phone ? PHONE : { width: 1280, height: 860 },
    ...(opts.phone ? { hasTouch: true, isMobile: true } : {}),
  });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: WHO, url: baseURL }]);
  if (opts.theme) await setTheme(ctx, baseURL, opts.theme);
  return ctx;
}

async function onboard(req: APIRequestContext) {
  await req.get('/api/track/projects');
  const db = e2eDb();
  try {
    await db.execute({ sql: "UPDATE users SET onboarded_at = COALESCE(onboarded_at, datetime('now')) WHERE email = ?", args: [WHO] });
  } finally {
    db.close();
  }
}

/** Sin scroll lateral y el elemento entero dentro del ancho de la pantalla. */
async function fits(page: Page, testId: string): Promise<string | null> {
  return page.evaluate((id) => {
    const doc = document.documentElement;
    if (doc.scrollWidth > doc.clientWidth + 1) return `horizontal scroll ${doc.scrollWidth} > ${doc.clientWidth}`;
    const el = document.querySelector(`[data-testid="${id}"]`);
    if (!el) return `${id} missing`;
    const r = el.getBoundingClientRect();
    if (r.left < -1 || r.right > doc.clientWidth + 1) return `${id} cut: ${Math.round(r.left)}..${Math.round(r.right)} of ${doc.clientWidth}`;
    return null;
  }, testId);
}

test.describe('Track: avisos de vencimiento', () => {
  test.describe.configure({ mode: 'serial', timeout: 300_000 });

  test('un issue vencido llega a la bandeja como "vencido", en cada aspecto y tema', async ({ browser, baseURL }) => {
    const ctx0 = await persona(browser, baseURL!);
    const req = ctx0.request;
    await onboard(req);
    expect((await req.put('/api/track/notify-prefs', { data: { emailMode: 'off', dueNotices: true } })).ok()).toBeTruthy();
    const team = (await (await req.post('/api/track/projects', { data: { name: `Due ${Math.random().toString(36).slice(2, 7)}` } })).json()) as { id: string };
    const created = await req.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Due ${Date.now()}` } });
    expect(created.ok(), await created.text()).toBeTruthy();
    const issue = (await created.json()) as { id: string };
    const due = new Date(Date.now() - 3 * 86_400_000).toISOString().slice(0, 10);
    const db = e2eDb();
    try {
      await db.execute({
        sql: 'UPDATE track_issues SET due_date = ?, assignee_id = (SELECT id FROM users WHERE email = ?) WHERE id = ?',
        args: [due, WHO, issue.id],
      });
    } finally {
      db.close();
    }
    const tick = await req.get('/api/cron/tick', { headers: CRON, timeout: 180_000 });
    expect(tick.ok(), await tick.text()).toBeTruthy();
    // Un segundo tick no repite el aviso.
    expect((await req.get('/api/cron/tick', { headers: CRON, timeout: 180_000 })).ok()).toBeTruthy();
    const check = e2eDb();
    try {
      const rows = await check.execute({
        sql: "SELECT meta FROM notifications WHERE source_id = ? AND type = 'track_reminder' AND user_id = (SELECT id FROM users WHERE email = ?)",
        args: [issue.id, WHO],
      });
      expect(rows.rows).toHaveLength(1);
      expect(JSON.parse(String(rows.rows[0].meta))).toMatchObject({ kind: 'overdue', dueDate: due });
    } finally {
      check.close();
    }

    const problems: string[] = [];
    try {
      for (const look of LOOKS) {
        expect((await req.put('/api/profile/look', { data: { look } })).ok()).toBeTruthy();
        for (const theme of ['light', 'dark'] as const) {
          for (const phone of [true, false]) {
            const ctx = await persona(browser, baseURL!, { phone, theme });
            const page = await ctx.newPage();
            await page.goto('/en/app/track/inbox', { waitUntil: 'networkidle' });
            await expect(page.locator('html')).toHaveAttribute('data-look', look);
            const row = page.locator('[data-testid="track-inbox-item"][data-reason="overdue"]').first();
            await expect(row).toBeVisible();
            await expect(row).toHaveAttribute('data-tab', 'priority');
            await expect(row.getByTestId('track-inbox-reason')).not.toBeEmpty();
            const bad = await fits(page, 'track-inbox-panel');
            if (bad) problems.push(`${look} ${theme} ${phone ? 390 : 1280}: ${bad}`);
            await ctx.close();
          }
        }
      }
    } finally {
      await req.put('/api/profile/look', { data: { look: 'current' } });
      await ctx0.close();
    }
    expect(problems).toEqual([]);
  });

  test('Ajustes › Avisos: la casilla apaga y prende los avisos de vencimiento', async ({ browser, baseURL }) => {
    const ctx0 = await persona(browser, baseURL!);
    const req = ctx0.request;
    await onboard(req);
    const problems: string[] = [];
    try {
      const page = await ctx0.newPage();
      await page.goto('/en/app/track/settings?tab=notifications', { waitUntil: 'networkidle' });
      const box = page.getByTestId('track-notify-due');
      await expect(box).toBeEnabled();
      await expect(box).toBeChecked();
      const form = page.getByTestId('track-notify-settings');
      const saved = () => page.waitForResponse((r) => r.url().endsWith('/api/track/notify-prefs') && r.request().method() === 'PUT');
      await box.uncheck();
      let wait = saved();
      await form.locator('button[type="submit"]').click();
      expect((await wait).ok()).toBeTruthy();
      expect(((await (await req.get('/api/track/notify-prefs')).json()) as { dueNotices: boolean }).dueNotices).toBe(false);
      await page.reload({ waitUntil: 'networkidle' });
      await expect(page.getByTestId('track-notify-due')).not.toBeChecked();
      await page.getByTestId('track-notify-due').check();
      wait = saved();
      await form.locator('button[type="submit"]').click();
      expect((await wait).ok()).toBeTruthy();
      expect(((await (await req.get('/api/track/notify-prefs')).json()) as { dueNotices: boolean }).dueNotices).toBe(true);
      await page.close();

      for (const look of LOOKS) {
        expect((await req.put('/api/profile/look', { data: { look } })).ok()).toBeTruthy();
        for (const theme of ['light', 'dark'] as const) {
          for (const phone of [true, false]) {
            const ctx = await persona(browser, baseURL!, { phone, theme });
            const p = await ctx.newPage();
            await p.goto('/en/app/track/settings?tab=notifications', { waitUntil: 'networkidle' });
            await expect(p.locator('html')).toHaveAttribute('data-look', look);
            await expect(p.getByTestId('track-notify-due')).toBeEnabled();
            for (const id of ['track-notify-due', 'track-notify-settings']) {
              const bad = await fits(p, id);
              if (bad) problems.push(`${look} ${theme} ${phone ? 390 : 1280}: ${bad}`);
            }
            await ctx.close();
          }
        }
      }
    } finally {
      await req.put('/api/profile/look', { data: { look: 'current' } });
      await ctx0.close();
    }
    expect(problems).toEqual([]);
  });
});
