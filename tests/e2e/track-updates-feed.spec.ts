import { expect, test, type APIResponse, type Page } from '@playwright/test';

/** Track › Updates (Pulse de Linear): updates de projects e initiatives en un feed. */

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

async function noSideScroll(page: Page) {
  const { scroll, inner } = await page.evaluate(() => ({ scroll: document.scrollingElement!.scrollWidth, inner: window.innerWidth }));
  expect(scroll).toBeLessThanOrEqual(inner + 1);
}

test('Para mí y Todos: el update de mi project y el de otro', async ({ page, request }) => {
  const { me } = await ok<{ me: string }>(request.get('/api/track/plans?meta=only'));
  const tag = uid();
  const mine = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Mine ${tag}`, leadId: me, status: 'in_progress' } }));
  const other = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Other ${tag}`, status: 'in_progress' } }));
  // Por si quien crea queda siguiendo el project: lo dejo de seguir para que no sea "para mí".
  await ok(request.put(`/api/track/plans/${other.id}/follow`, { data: { following: false } }));
  await ok(request.post(`/api/track/plans/${mine.id}/updates`, { data: { health: 'on_track', body: `Shipped beta ${tag}` } }));
  await ok(request.post(`/api/track/plans/${other.id}/updates`, { data: { health: 'at_risk', body: `Vendor late ${tag}` } }));

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/en/app/track/updates', { waitUntil: 'networkidle' });
  const feed = page.getByTestId('tp-pulse-feed');
  const item = (body: string) => feed.getByTestId('tp-pulse-item').filter({ hasText: body });
  await expect(page.getByTestId('tp-pulse-tab-for_me')).toHaveAttribute('aria-selected', 'true');
  await expect(item(`Shipped beta ${tag}`)).toHaveCount(1);
  await expect(item(`Vendor late ${tag}`)).toHaveCount(0);

  // Flecha a la izquierda da la vuelta hasta Recientes (Todos) y queda en la URL.
  await page.getByTestId('tp-pulse-tab-for_me').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByTestId('tp-pulse-tab-all')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('tp-pulse-tab-all')).toBeFocused();
  await expect(page).toHaveURL(/tab=all/);
  await expect(item(`Vendor late ${tag}`)).toHaveCount(1);
  await expect(item(`Shipped beta ${tag}`)).toHaveCount(1);

  // El nombre del project lleva a su pestaña de updates.
  await expect(item(`Vendor late ${tag}`).getByTestId('tp-pulse-parent')).toHaveAttribute('href', new RegExp(`/app/track/projects/${other.id}\\?tab=updates$`));

  // La pestaña queda al recargar.
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('tp-pulse-tab-all')).toHaveAttribute('aria-selected', 'true');
});

test('Updates a 390 px en oscuro, sin scroll lateral', async ({ page, request }) => {
  const { me } = await ok<{ me: string }>(request.get('/api/track/plans?meta=only'));
  const plan = await ok<{ id: string }>(
    request.post('/api/track/plans', { data: { name: `A project with a long name to check that the header wraps ${uid()}`, leadId: me, status: 'in_progress' } }),
  );
  await ok(
    request.post(`/api/track/plans/${plan.id}/updates`, {
      data: { health: 'off_track', body: 'A long update body with a very-long-unbroken-token-that-should-wrap-inside-the-card-without-pushing-the-page-sideways and a list:\n\n- one\n- two' },
    }),
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/app/track/updates', { waitUntil: 'networkidle' });
  await page.context().addCookies([{ name: 'zs_theme', value: 'dark', url: page.url() }]);
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('tp-pulse-item').first()).toBeVisible();
  await noSideScroll(page);
  await page.screenshot({ path: process.env.PULSE_SHOT || 'test-results/track-updates-390-dark.png', fullPage: true });
});

test('Populares: el update con reacciones y comentarios, y reaccionar desde el feed', async ({ page, request }) => {
  const { me } = await ok<{ me: string }>(request.get('/api/track/plans?meta=only'));
  const tag = uid();
  const plan = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Pulse ${tag}`, leadId: me, status: 'in_progress' } }));
  const hot = await ok<{ id: string }>(request.post(`/api/track/plans/${plan.id}/updates`, { data: { health: 'on_track', body: `Hot ${tag}` } }));
  const quiet = await ok<{ id: string }>(request.post(`/api/track/plans/${plan.id}/updates`, { data: { health: 'on_track', body: `Quiet ${tag}` } }));
  // Mucho movimiento para quedar entre los primeros aunque otras pruebas dejen updates con reacciones.
  for (const emoji of ['🎉', '🚀', '❤️', '👀']) await ok(request.put(`/api/track/plan-updates/${hot.id}/comments`, { data: { emoji } }));
  for (let i = 0; i < 4; i++) await ok(request.post(`/api/track/plan-updates/${hot.id}/comments`, { data: { body: `c${i} ${tag}` } }));

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/en/app/track/updates?tab=popular', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('tp-pulse-tab-popular')).toHaveAttribute('aria-selected', 'true');
  const feed = page.getByTestId('tp-pulse-feed');
  const item = (body: string) => feed.getByTestId('tp-pulse-item').filter({ hasText: body });
  await expect(item(`Hot ${tag}`)).toHaveCount(1);
  await expect(item(`Quiet ${tag}`)).toHaveCount(0);
  await expect(item(`Hot ${tag}`).getByTestId('tp-reaction')).toHaveCount(4);
  // Las reacciones arrancan alineadas con el texto del update (sin la sangría de los comentarios).
  const bodyX = (await item(`Hot ${tag}`).locator('.tp-pulse-body').boundingBox())!.x;
  const reactionX = (await item(`Hot ${tag}`).getByTestId('tp-reaction').first().boundingBox())!.x;
  expect(Math.abs(reactionX - bodyX)).toBeLessThanOrEqual(1);

  // Flechas: de Populares a Recientes, donde está el update sin movimiento.
  await page.getByTestId('tp-pulse-tab-popular').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByTestId('tp-pulse-tab-all')).toHaveAttribute('aria-selected', 'true');
  await expect(page).toHaveURL(/tab=all/);
  const q = item(`Quiet ${tag}`);
  await expect(q).toHaveCount(1);
  await expect(q.getByTestId('tp-reaction')).toHaveCount(0);

  // Reaccionar desde el feed: queda puesta y se guarda.
  await q.getByRole('button', { name: 'Add reaction' }).click();
  await page.getByRole('menuitem', { name: '👍' }).click();
  await expect(q.getByTestId('tp-reaction')).toHaveCount(1);
  await expect(q.getByTestId('tp-reaction')).toHaveAttribute('aria-pressed', 'true');
  const saved = await ok<{ reactions: Array<{ emoji: string; target_id: string }> }>(request.get(`/api/track/plan-updates/${quiet.id}/comments`));
  expect(saved.reactions.filter((r) => r.target_id === quiet.id).map((r) => r.emoji)).toEqual(['👍']);

  // Clic en la propia la saca.
  await q.getByTestId('tp-reaction').click();
  await expect(q.getByTestId('tp-reaction')).toHaveCount(0);
});

test('Populares a 390 px en oscuro, sin scroll lateral', async ({ page, request }) => {
  const { me } = await ok<{ me: string }>(request.get('/api/track/plans?meta=only'));
  const plan = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Popular narrow ${uid()}`, leadId: me, status: 'in_progress' } }));
  const u = await ok<{ id: string }>(request.post(`/api/track/plans/${plan.id}/updates`, { data: { health: 'at_risk', body: 'Narrow popular update' } }));
  for (const emoji of ['👍', '👎', '❤️', '🎉', '😄', '😕', '👀', '🚀']) await ok(request.put(`/api/track/plan-updates/${u.id}/comments`, { data: { emoji } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/en/app/track/updates?tab=popular', { waitUntil: 'networkidle' });
  await page.context().addCookies([{ name: 'zs_theme', value: 'dark', url: page.url() }]);
  await page.reload({ waitUntil: 'networkidle' });
  const first = page.getByTestId('tp-pulse-item').first();
  await expect(first).toBeVisible();
  await expect(first.getByTestId('tp-reaction').first()).toBeVisible();
  await noSideScroll(page);
});

test('Escuchar: lee los updates cargados uno por uno, marca el que suena y se detiene', async ({ page, request }) => {
  // Voz del navegador falsa: guarda lo que se le pide leer y termina cuando la prueba dice.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown>;
    const state = { spoken: [] as string[], cancels: 0, current: null as null | { text: string; onend?: () => void } };
    w.__speech = state;
    w.__endCurrent = () => {
      const u = state.current;
      state.current = null;
      u?.onend?.();
    };
    class FakeUtterance {
      text: string;
      lang = '';
      onend?: () => void;
      onerror?: () => void;
      constructor(text: string) {
        this.text = text;
      }
    }
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: FakeUtterance, configurable: true, writable: true });
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: {
        speak(u: { text: string; onend?: () => void }) {
          state.spoken.push(u.text);
          state.current = u;
        },
        cancel() {
          state.cancels += 1;
          state.current = null;
        },
      },
    });
  });
  const { me } = await ok<{ me: string }>(request.get('/api/track/plans?meta=only'));
  const tag = uid();
  const plan = await ok<{ id: string }>(request.post('/api/track/plans', { data: { name: `Listen ${tag}`, leadId: me, status: 'in_progress' } }));
  await ok(
    request.post(`/api/track/plans/${plan.id}/updates`, {
      data: { health: 'on_track', body: `**Shipped** the [beta](https://example.com/b) ${tag}\n\n\`\`\`\nconst secret = 1\n\`\`\`` },
    }),
  );

  await page.setViewportSize({ width: 1280, height: 860 });
  await page.goto('/en/app/track/updates?tab=all', { waitUntil: 'networkidle' });
  await expect(page.getByTestId('tp-pulse-item').first()).toBeVisible();
  const listen = page.getByTestId('tp-pulse-listen');
  await expect(listen).toHaveAttribute('aria-pressed', 'false');
  await listen.click();
  await expect(listen).toHaveAttribute('aria-pressed', 'true');
  // El primero del feed es el que suena.
  await expect(page.getByTestId('tp-pulse-item').first()).toHaveAttribute('data-speaking', 'true');
  await expect(page.locator('[data-testid="tp-pulse-item"][data-speaking]')).toHaveCount(1);

  // Avanzar hasta el update de esta prueba (otras pueden haber dejado updates más nuevos).
  const mine = page.getByTestId('tp-pulse-item').filter({ hasText: `Listen ${tag}` });
  const spoken = () => page.evaluate(() => (window as unknown as { __speech: { spoken: string[] } }).__speech.spoken);
  for (let i = 0; i < 30 && !(await spoken()).some((s) => s.includes(tag)); i++) {
    await page.evaluate(() => (window as unknown as { __endCurrent: () => void }).__endCurrent());
  }
  const text = (await spoken()).find((s) => s.includes(tag)) ?? '';
  expect(text).toContain(`Listen ${tag}`);
  expect(text).toContain(`Shipped the beta ${tag}.`);
  expect(text).not.toContain('https://');
  expect(text).not.toContain('secret');
  await expect(mine).toHaveAttribute('data-speaking', 'true');

  // Detener: corta la voz y no queda ninguno marcado.
  await listen.click();
  await expect(listen).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('[data-testid="tp-pulse-item"][data-speaking]')).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as { __speech: { cancels: number } }).__speech.cancels)).toBeGreaterThan(0);

  // Cambiar de pestaña también corta la lectura.
  await listen.click();
  await expect(listen).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('tp-pulse-tab-for_me').click();
  await expect(listen).toHaveAttribute('aria-pressed', 'false');
});
