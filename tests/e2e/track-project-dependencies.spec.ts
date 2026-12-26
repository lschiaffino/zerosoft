import { expect, test, type APIResponse } from '@playwright/test';
import { PHONE, check, setTheme, settle } from './responsive-audit';

/**
 * Dependencias entre projects (como Linear): en el Overview se suman
 * "Bloqueado por" y "Bloquea a" desde un buscador (mouse y teclado), se marca
 * el conflicto de fechas, se quita con la ✕; el roadmap dibuja la línea (roja
 * con conflicto); no se aceptan círculos; a 390 px y en oscuro no hay scroll
 * lateral. Todo por testid, rol y lo que devuelve la API. Borra lo que crea.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

// Fechas relativas a hoy: el roadmap abre centrado en hoy.
const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

test('Dependencias de project: sumar con mouse y teclado, conflicto de fechas, roadmap, círculos y quitar', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const tag = uid();
  const api = await ok<{ id: string; name: string }>(
    request.post('/api/track/plans', { data: { name: `Dep API ${tag}`, status: 'in_progress', startDate: day(0), targetDate: day(12) } }),
  );
  const app = await ok<{ id: string; name: string }>(
    request.post('/api/track/plans', { data: { name: `Dep App ${tag}`, status: 'planned', startDate: day(6), targetDate: day(20) } }),
  );
  const docs = await ok<{ id: string; name: string }>(request.post('/api/track/plans', { data: { name: `Dep Docs ${tag}` } }));
  try {
    await page.goto(`/en/app/track/projects/${app.id}`, { waitUntil: 'networkidle' });
    const card = page.getByTestId('tp-dependencies');
    await expect(card).toBeVisible();
    await expect(card.getByTestId('tp-dep')).toHaveCount(0);

    // 1) Bloqueado por API, con el mouse: API termina después de que empieza App → conflicto.
    await card.getByTestId('tp-dep-add-blocked_by').click();
    const menu = page.getByTestId('tp-dep-add-blocked_by-menu');
    await expect(menu).toBeVisible();
    await page.keyboard.type(`Dep API ${tag}`);
    await expect(menu.getByRole('option')).toHaveCount(1);
    await menu.getByRole('option').click();
    await expect(menu).toHaveCount(0);
    const blockedBy = card.getByTestId('tp-deps-blocked_by').getByTestId('tp-dep');
    await expect(blockedBy).toHaveCount(1);
    await expect(blockedBy).toHaveAttribute('data-conflict', '1');
    await expect(blockedBy.getByTestId('tp-dep-conflict')).toBeVisible();

    // 2) Bloquea a Docs, solo con el teclado: foco, Enter abre, tipear, Enter elige.
    await card.getByTestId('tp-dep-add-blocking').focus();
    await page.keyboard.press('Enter');
    const menu2 = page.getByTestId('tp-dep-add-blocking-menu');
    await expect(menu2).toBeVisible();
    // Lo que ya está enlazado no se ofrece.
    await page.keyboard.type(`Dep API ${tag}`);
    await expect(menu2.getByRole('option')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(menu2).toHaveCount(0);
    await card.getByTestId('tp-dep-add-blocking').focus();
    await page.keyboard.press('Enter');
    await expect(menu2).toBeVisible();
    await page.keyboard.type(`Dep Docs ${tag}`);
    await expect(menu2.getByRole('option')).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(card.getByTestId('tp-deps-blocking').getByTestId('tp-dep')).toHaveCount(1);

    // 3) Sin círculos: Docs no puede bloquear a API (API → App → Docs).
    const cycle = await request.post(`/api/track/plans/${docs.id}/dependencies`, { data: { otherId: api.id, type: 'blocking' } });
    expect(cycle.status()).toBe(400);
    expect(((await cycle.json()) as { error: string }).error).toBe('cycle');

    // 4) Roadmap: la línea de API a App, roja por el conflicto.
    await page.goto('/en/app/track/roadmap?zoom=week', { waitUntil: 'networkidle' });
    const line = page.locator(`[data-testid="tp-dep-line"][data-dep-key="${api.id}-${app.id}"]`);
    await expect(line).toHaveCount(1);
    await expect(line).toHaveAttribute('data-conflict', '1');

    // 5) API termina antes: el conflicto se va en la página y en el roadmap.
    await ok(request.patch(`/api/track/plans/${api.id}`, { data: { targetDate: day(5) } }));
    await page.reload({ waitUntil: 'networkidle' });
    await expect(line).toHaveAttribute('data-conflict', '0');
    await page.goto(`/en/app/track/projects/${app.id}`, { waitUntil: 'networkidle' });
    await expect(card.getByTestId('tp-deps-blocked_by').getByTestId('tp-dep')).toHaveAttribute('data-conflict', '0');

    // 6) A 390 px y en oscuro: sin scroll lateral.
    await page.context().addCookies([{ name: 'zs_theme', value: 'dark', url: page.url() }]);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(card.getByTestId('tp-dep')).toHaveCount(2);
    const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
    expect(scroll).toBeLessThanOrEqual(inner + 1);

    // 7) Quitar con la ✕: queda en el historial de los dos.
    await card.getByTestId('tp-deps-blocked_by').getByTestId('tp-dep-remove').click();
    await expect(card.getByTestId('tp-deps-blocked_by')).toHaveCount(0);
    const deps = await ok<{ blockedBy: unknown[]; blocking: Array<{ id: string }> }>(request.get(`/api/track/plans/${app.id}/dependencies`));
    expect(deps.blockedBy).toEqual([]);
    expect(deps.blocking.map((d) => d.id)).toEqual([docs.id]);
    const events = await ok<{ events: Array<{ type: string }> }>(request.get(`/api/track/plans/${api.id}/updates`));
    expect(events.events.map((e) => e.type)).toEqual(expect.arrayContaining(['dependency_added', 'dependency_removed']));
  } finally {
    for (const p of [api, app, docs]) await request.delete(`/api/track/plans/${p.id}`);
  }
});

test('Dependencias ancladas a un milestone: elegir con mouse y teclado, conflicto por esas fechas, roadmap y Esc', async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const tag = uid();
  const blocker = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Anchor API ${tag}`, status: 'in_progress', startDate: day(-2), targetDate: day(20) } }));
  const blocked = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Anchor App ${tag}`, status: 'planned', startDate: day(8), targetDate: day(30) } }));
  try {
    const beta = await ok<{ id: string }>(request.post(`/api/track/plans/${blocker.id}/milestones`, { data: { name: `Beta ${tag}`, targetDate: day(5) } }));
    const launch = await ok<{ id: string }>(request.post(`/api/track/plans/${blocked.id}/milestones`, { data: { name: `Launch ${tag}`, targetDate: day(15) } }));
    await ok(request.post(`/api/track/plans/${blocked.id}/dependencies`, { data: { otherId: blocker.id, type: 'blocked_by' } }));

    await page.goto(`/en/app/track/projects/${blocked.id}`, { waitUntil: 'networkidle' });
    const card = page.getByTestId('tp-dependencies');
    const row = card.getByTestId('tp-deps-blocked_by').getByTestId('tp-dep');
    // Entera: API termina (día 20) después de que empieza App (día 8).
    await expect(row).toHaveAttribute('data-conflict', '1');
    await expect(row).toHaveAttribute('data-anchored', '0');
    await expect(row.getByTestId('tp-dep-anchor')).toHaveCount(0);

    // 1) Con el mouse: el rombo abre las anclas; Beta (día 5) del lado de API → sin conflicto.
    const toggle = row.getByTestId('tp-dep-anchor-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const editor = row.getByTestId('tp-dep-anchors');
    await expect(editor).toBeVisible();
    const saved = page.waitForResponse((r) => r.url().endsWith(`/api/track/plans/${blocked.id}/dependencies`) && r.request().method() === 'PATCH');
    await editor.getByTestId('tp-dep-anchor-blocker').selectOption(beta.id);
    expect((await saved).ok()).toBe(true);
    await expect(row).toHaveAttribute('data-anchored', '1');
    await expect(row).toHaveAttribute('data-conflict', '0');
    await expect(row.getByTestId('tp-dep-anchor')).toBeVisible();

    // 2) Con el teclado: el lado de App a Launch (día 15); Beta (día 5) llega antes → sin conflicto. Esc cierra y vuelve el foco al rombo.
    const blockedSelect = editor.getByTestId('tp-dep-anchor-blocked');
    await blockedSelect.focus();
    const saved2 = page.waitForResponse((r) => r.url().endsWith(`/api/track/plans/${blocked.id}/dependencies`) && r.request().method() === 'PATCH');
    await blockedSelect.selectOption(launch.id);
    expect((await saved2).ok()).toBe(true);
    await expect(blockedSelect).toHaveValue(launch.id);
    await blockedSelect.focus();
    await page.keyboard.press('Escape');
    await expect(editor).toHaveCount(0);
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    const deps = await ok<{ blockedBy: Array<{ blocker_milestone: { id: string } | null; blocked_milestone: { id: string } | null; conflict: boolean }> }>(
      request.get(`/api/track/plans/${blocked.id}/dependencies`),
    );
    expect(deps.blockedBy[0]).toMatchObject({ blocker_milestone: { id: beta.id }, blocked_milestone: { id: launch.id }, conflict: false });

    // 3) Desde el otro project se ve la misma ancla (bloquea a App).
    await page.goto(`/en/app/track/projects/${blocker.id}`, { waitUntil: 'networkidle' });
    const other = card.getByTestId('tp-deps-blocking').getByTestId('tp-dep');
    await expect(other).toHaveAttribute('data-anchored', '1');

    // 4) Roadmap: la línea sale del rombo de Beta y llega al de Launch, sin conflicto.
    await page.goto('/en/app/track/roadmap?zoom=week', { waitUntil: 'networkidle' });
    const line = page.locator(`[data-testid="tp-dep-line"][data-dep-key="${blocker.id}-${blocked.id}"]`);
    await expect(line).toHaveAttribute('data-anchored', '1');
    await expect(line).toHaveAttribute('data-conflict', '0');

    // 5) Beta se corre al día 18, después de Launch (15): conflicto en la línea y en la página.
    await ok(request.patch(`/api/track/plan-milestones/${beta.id}`, { data: { targetDate: day(18) } }));
    await page.reload({ waitUntil: 'networkidle' });
    await expect(line).toHaveAttribute('data-conflict', '1');
    await page.goto(`/en/app/track/projects/${blocked.id}`, { waitUntil: 'networkidle' });
    await expect(row).toHaveAttribute('data-conflict', '1');
    await expect(row.getByTestId('tp-dep-conflict')).toBeVisible();

    // 6) Volver al project entero desde el selector (opción vacía).
    await row.getByTestId('tp-dep-anchor-toggle').click();
    const saved3 = page.waitForResponse((r) => r.url().endsWith(`/api/track/plans/${blocked.id}/dependencies`) && r.request().method() === 'PATCH');
    await row.getByTestId('tp-dep-anchor-blocker').selectOption('');
    expect((await saved3).ok()).toBe(true);
    await expect(row.getByTestId('tp-dep-anchor-blocker')).toHaveValue('');
  } finally {
    for (const p of [blocker, blocked]) await request.delete(`/api/track/plans/${p.id}`);
  }
});

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');

test('Dependencias de project en los cinco aspectos: página y roadmap, claro y oscuro, 1280 y 390', async ({ browser, request, baseURL }) => {
  test.setTimeout(600_000);
  const tag = uid();
  const blocker = await ok<{ id: string }>(
    request.post('/api/track/plans', { data: { name: `Looks blocker with a fairly long project name ${tag}`, status: 'in_progress', startDate: day(-2), targetDate: day(10) } }),
  );
  const blocked = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Looks blocked ${tag}`, status: 'planned', startDate: day(4), targetDate: day(18) } }));
  const after = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Looks after ${tag}`, startDate: day(20), targetDate: day(30) } }));
  await ok(request.post(`/api/track/plans/${blocked.id}/dependencies`, { data: { otherId: blocker.id, type: 'blocked_by' } }));
  // La de "after" anclada al milestone de Blocked (un nombre largo, para ver cómo se corta).
  const ms = await ok<{ id: string }>(request.post(`/api/track/plans/${blocked.id}/milestones`, { data: { name: `Public beta with a long milestone name ${tag}`, targetDate: day(12) } }));
  await ok(request.post(`/api/track/plans/${blocked.id}/dependencies`, { data: { otherId: after.id, type: 'blocking', blockerMilestoneId: ms.id } }));
  const combos: Array<{ look: (typeof LOOKS)[number]; theme: 'light' | 'dark'; phone: boolean }> = [
    { look: 'current', theme: 'light', phone: false },
    { look: 'current', theme: 'dark', phone: false },
    ...LOOKS.map((look, i) => ({ look, theme: i % 2 ? ('dark' as const) : ('light' as const), phone: true })),
    ...LOOKS.slice(1).map((look, i) => ({ look, theme: i % 2 ? ('light' as const) : ('dark' as const), phone: false })),
  ];
  try {
    for (const { look, theme, phone } of combos) {
      await ok(request.put('/api/profile/look', { data: { look } }));
      // En el teléfono, un contexto táctil (como el resto de las pruebas de aspectos): los controles crecen para el dedo.
      const ctx = await browser.newContext({ baseURL, viewport: phone ? PHONE : { width: 1280, height: 860 }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
      await setTheme(ctx, baseURL!, theme);
      const page = await ctx.newPage();
      await page.goto(`/en/app/track/projects/${blocked.id}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const card = page.getByTestId('tp-dependencies');
      await expect(card.getByTestId('tp-dep')).toHaveCount(2);
      await card.scrollIntoViewIfNeeded();
      const shot = `${look}-${theme}-${phone ? 390 : 1280}`;
      await check(page, `track deps ${look} ${theme} ${phone ? 390 : 1280} project`, { tap: phone });
      // La anclada muestra su resumen; el rombo abre los dos selectores.
      const anchoredRow = card.getByTestId('tp-deps-blocking').getByTestId('tp-dep');
      await expect(anchoredRow).toHaveAttribute('data-anchored', '1');
      await expect(anchoredRow.getByTestId('tp-dep-anchor')).toBeVisible();
      await anchoredRow.getByTestId('tp-dep-anchor-toggle').click();
      await expect(anchoredRow.getByTestId('tp-dep-anchors')).toBeVisible();
      await expect(anchoredRow.getByTestId('tp-dep-anchor-blocker')).toHaveValue(ms.id);
      await card.scrollIntoViewIfNeeded();
      await check(page, `track deps ${look} ${theme} ${phone ? 390 : 1280} anchors`, { tap: phone });
      if (SHOTS) await card.screenshot({ path: `${SHOTS}/track-deps-anchors-${shot}.png` });
      // Esc con el foco en el rombo (recién tocado) también cierra.
      await page.keyboard.press('Escape');
      await expect(anchoredRow.getByTestId('tp-dep-anchors')).toHaveCount(0);
      await card.getByTestId('tp-dep-add-blocking').click();
      await expect(page.getByTestId('tp-dep-add-blocking-menu')).toBeVisible();
      await check(page, `track deps ${look} ${theme} ${phone ? 390 : 1280} picker`, { tap: phone });
      await page.keyboard.press('Escape');
      await page.goto('/en/app/track/roadmap?zoom=week', { waitUntil: 'domcontentloaded' });
      await settle(page);
      await expect(page.locator(`[data-testid="tp-dep-line"][data-dep-key="${blocker.id}-${blocked.id}"]`)).toHaveCount(1);
      await page.getByTestId('tp-bar').filter({ hasText: `Looks blocked ${tag}` }).scrollIntoViewIfNeeded();
      await check(page, `track deps ${look} ${theme} ${phone ? 390 : 1280} roadmap`, { tap: phone });
      await expect(page.locator(`[data-testid="tp-dep-line"][data-dep-key="${blocked.id}-${after.id}"]`)).toHaveAttribute('data-anchored', '1');
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-deps-roadmap-${shot}.png` });
      await ctx.close();
    }
  } finally {
    await request.put('/api/profile/look', { data: { look: 'current' } });
    for (const p of [blocker, blocked, after]) await request.delete(`/api/track/plans/${p.id}`);
  }
});
