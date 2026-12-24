import { expect, test, type APIResponse, type Browser, type BrowserContext } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * CRM: cerrar un deal como en HubSpot. Un deal creado directamente en una etapa de ganado o perdido nace
 * cerrado (no cuenta como pipeline abierto); al ganar o perder un deal su fecha de cierre pasa a hoy, y el
 * ajuste del pipeline (Ajustes › Ventas › Reglas de pipeline) lo apaga. Otro ajuste, apagado por defecto,
 * borra la fecha al reabrir un deal ganado o perdido. Los ajustes, en los cinco aspectos.
 * Un workspace propio por test; datos inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, opts: { phone?: boolean; theme?: 'light' | 'dark' } = {}): Promise<BrowserContext> {
  const ctx = await browser.newContext({ baseURL, viewport: opts.phone ? PHONE : { width: 1280, height: 900 }, ...(opts.phone ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, opts.theme ?? 'light');
  return ctx;
}

type Deal = { id: string; close_date: string | null; closed_at: string | null };

/** Workspace nuevo con un pipeline propio: Lead, Demo, Won (ganado) y Lost (perdido). */
async function workspace(browser: Browser, baseURL: string, label: string) {
  const tag = uid();
  const email = `${label}-${tag}@crm-close-e2e.test`;
  const ctx = await contextFor(browser, baseURL, email);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Close ${label}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const pipeline = await ok<{ id: string }>(ctx.request.post('/api/crm/pipelines', { data: { name: `Close ${tag}` } }));
  const stage = async (name: string, flags?: { isWon?: boolean; isLost?: boolean }) => {
    const s = await ok<{ id: string }>(ctx.request.post(`/api/crm/pipelines/${pipeline.id}/stages`, { data: { name } }));
    if (flags) await ok(ctx.request.patch(`/api/crm/stages/${s.id}`, { data: flags }));
    return s.id;
  };
  const stages = { lead: await stage('Lead'), demo: await stage('Demo'), won: await stage('Won', { isWon: true }), lost: await stage('Lost', { isLost: true }) };
  const create = (name: string, stageId: string, extra: Record<string, unknown> = {}) =>
    ok<Deal>(ctx.request.post('/api/crm/deals', { data: { name: `${name} ${tag}`, amount: 1000, pipelineId: pipeline.id, stageId, ...extra } }));
  const move = (id: string, stageId: string, extra: Record<string, unknown> = {}) => ok<Deal>(ctx.request.post(`/api/crm/deals/${id}/move`, { data: { stageId, ...extra } }));
  return { ctx, email, tag, pipelineId: pipeline.id, stages, create, move };
}

/** Hoy según el servidor: la zona de quien mira (cookie tz) o, sin cookie, UTC. Cerca de medianoche pueden diferir. */
function todays(): string[] {
  const now = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  const local = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
  return [...new Set([now.toISOString().slice(0, 10), local])];
}

test('un deal creado en ganado o perdido nace cerrado y no cuenta como pipeline abierto', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'born');
  try {
    const open = await ws.create('Open deal', ws.stages.lead);
    const won = await ws.create('Won deal', ws.stages.won);
    const lost = await ws.create('Lost deal', ws.stages.lost, { closeDate: '2026-01-15' });
    expect(open.closed_at).toBeNull();
    expect(won.closed_at).toBeTruthy();
    expect(todays()).toContain(won.close_date);
    // Con una fecha de cierre pasada, cuenta como cerrado ese día.
    expect(lost.closed_at).toBe('2026-01-15 00:00:00');

    const page = await ws.ctx.newPage();
    await page.goto('/en/app/crm', { waitUntil: 'networkidle' });
    const stat = (label: string) => page.locator('.stat-card', { hasText: label }).locator('.stat-num');
    // Solo el abierto cuenta en el pipeline; el ganado, en lo ganado del mes.
    await expect(stat('Open deals')).toHaveText('1');
    await expect(stat('Won this month')).toHaveText('1');
  } finally {
    await ws.ctx.close();
  }
});

test('al ganar un deal su fecha de cierre pasa a hoy; el ajuste del pipeline lo apaga', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const ws = await workspace(browser, baseURL!, 'move');
  try {
    const first = await ws.create('First', ws.stages.lead, { closeDate: '2027-03-31' });
    // Entre etapas abiertas no cambia.
    expect((await ws.move(first.id, ws.stages.demo)).close_date).toBe('2027-03-31');
    const won = await ws.move(first.id, ws.stages.won);
    expect(todays()).toContain(won.close_date);
    expect(won.closed_at).toBeTruthy();
    // Reabrir conserva la fecha.
    const reopened = await ws.move(first.id, ws.stages.demo);
    expect(reopened.closed_at).toBeNull();
    expect(reopened.close_date).toBe(won.close_date);

    // La fecha queda en el historial de la propiedad del deal.
    const history = await ok<Array<{ field: string; oldValue: string; newValue: string }>>(ws.ctx.request.get(`/api/crm/history?entity=deal&entityId=${first.id}`));
    expect(history.some((e) => e.field === 'close_date' && e.oldValue === '2027-03-31' && e.newValue === won.close_date)).toBe(true);

    // Ajustes › Ventas › Reglas de pipeline: viene prendido; al apagarlo, se guarda y queda al recargar.
    const page = await ws.ctx.newPage();
    await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('pipeline-rules');
    await panel.getByTestId('pipeline-rules-pipeline').selectOption(ws.pipelineId);
    const toggle = panel.getByTestId('pipeline-rule-close-date-toggle');
    await expect(toggle).toBeChecked();
    const saved = page.waitForResponse((r) => r.url().endsWith(`/api/crm/pipelines/${ws.pipelineId}`) && r.request().method() === 'PATCH');
    await toggle.uncheck();
    expect((await saved).ok()).toBe(true);
    await expect(panel.getByRole('status')).toBeVisible();
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('pipeline-rules-pipeline').selectOption(ws.pipelineId);
    await expect(page.getByTestId('pipeline-rule-close-date-toggle')).not.toBeChecked();

    // Apagado: ganar un deal deja su fecha como estaba.
    const second = await ws.create('Second', ws.stages.lead, { closeDate: '2027-04-30' });
    const secondWon = await ws.move(second.id, ws.stages.won);
    expect(secondWon.close_date).toBe('2027-04-30');
    expect(secondWon.closed_at).toBeTruthy();

    // No es un ajuste de cualquiera: lo cambian owners y admins.
    const strangerEmail = `stranger-${ws.tag}@crm-close-e2e.test`;
    const stranger = await contextFor(browser, baseURL!, strangerEmail);
    try {
      await ok(stranger.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Other', locale: 'en', apps: ['crm'] } }));
      const res = await stranger.request.patch(`/api/crm/pipelines/${ws.pipelineId}`, { data: { closeDateAuto: true } });
      expect(res.status()).toBe(404);
    } finally {
      await stranger.close();
    }
  } finally {
    await ws.ctx.close();
  }
});

test('con el ajuste prendido, reabrir un deal ganado borra su fecha de cierre', async ({ browser, baseURL }) => {
  test.setTimeout(240_000);
  const ws = await workspace(browser, baseURL!, 'reopen');
  try {
    // Apagado por defecto: reabrir conserva la fecha.
    const kept = await ws.create('Kept', ws.stages.won, { closeDate: '2026-02-10' });
    expect((await ws.move(kept.id, ws.stages.demo)).close_date).toBe('2026-02-10');

    const page = await ws.ctx.newPage();
    await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'networkidle' });
    const panel = page.getByTestId('pipeline-rules');
    await panel.getByTestId('pipeline-rules-pipeline').selectOption(ws.pipelineId);
    const toggle = panel.getByTestId('pipeline-rule-close-date-reopen-toggle');
    await expect(toggle).not.toBeChecked();
    const saved = page.waitForResponse((r) => r.url().endsWith(`/api/crm/pipelines/${ws.pipelineId}`) && r.request().method() === 'PATCH');
    await toggle.check();
    expect((await saved).ok()).toBe(true);
    await expect(panel.getByRole('status')).toBeVisible();
    await page.reload({ waitUntil: 'networkidle' });
    await page.getByTestId('pipeline-rules-pipeline').selectOption(ws.pipelineId);
    await expect(page.getByTestId('pipeline-rule-close-date-reopen-toggle')).toBeChecked();
    // La fecha automática al cerrar sigue como estaba.
    await expect(page.getByTestId('pipeline-rule-close-date-toggle')).toBeChecked();

    // Prendido: ganar pone hoy y reabrir la borra.
    const first = await ws.create('First', ws.stages.lead, { closeDate: '2027-03-31' });
    const won = await ws.move(first.id, ws.stages.won);
    expect(todays()).toContain(won.close_date);
    const reopened = await ws.move(first.id, ws.stages.demo);
    expect(reopened.closed_at).toBeNull();
    expect(reopened.close_date).toBeNull();
    const history = await ok<Array<{ field: string; oldValue: string; newValue: string | null }>>(ws.ctx.request.get(`/api/crm/history?entity=deal&entityId=${first.id}`));
    expect(history.some((e) => e.field === 'close_date' && e.oldValue === won.close_date && !e.newValue)).toBe(true);
  } finally {
    await ws.ctx.close();
  }
});

test('el ajuste de fecha de cierre en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const ws = await workspace(browser, baseURL!, 'looks');
  await ws.ctx.close();
  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'light', phone: false },
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
  ];
  const errors: string[] = [];
  for (const { look, theme, phone } of combos) {
    const ctx = await contextFor(browser, baseURL!, ws.email, { phone, theme });
    try {
      await ok(ctx.request.put('/api/profile/look', { data: { look } }));
      const page = await ctx.newPage();
      page.on('pageerror', (e) => errors.push(`${page.url()} pageerror ${e.message}`));
      page.on('response', (r) => {
        if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`);
      });
      await page.goto('/en/app/crm/settings?tab=sales', { waitUntil: 'domcontentloaded' });
      await settle(page);
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const block = page.getByTestId('pipeline-rule-close-date');
      await block.scrollIntoViewIfNeeded();
      await expect(block.getByTestId('pipeline-rule-close-date-toggle')).toBeVisible();
      await expect(block.getByTestId('pipeline-rule-close-date-reopen-toggle')).toBeVisible();
      expect(await block.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${look} ${theme} ${phone ? 390 : 1280}: el bloque scrollea de costado`).toBe(true);
      await check(page, `crm close date setting ${look} ${theme} ${phone ? 390 : 1280}`, { tap: phone });
    } finally {
      await ctx.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
