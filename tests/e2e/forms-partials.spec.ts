import { e2eDb } from './helpers/db';
import { switchLook } from './helpers/look';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Forms: respuestas parciales de punta a punta. Con el ajuste prendido, quien
 * responde ve la casilla en cada modo (de a una con y sin bienvenida, y la
 * página clásica), puede tildarla después de contestar, recargar sin abrir otra
 * fila y destildarla para borrarla. Quien administra la ve en Respuestas ›
 * Parciales, y al enviar la parcial se reemplaza por la completa. Con el
 * ajuste apagado, la pestaña lo dice y lleva al ajuste.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

type Opts = { partials: boolean; mode?: 'conversational' | 'classic'; welcome?: boolean };

/** Form de contacto publicado (nombre, email, mensaje) con los ajustes dados. */
async function makeForm(request: APIRequestContext, o: Opts) {
  const created = await request.post('/api/forms', { data: { name: `Partials ${uid()}`, template: 'contact' } });
  expect(created.ok()).toBe(true);
  const { form } = (await created.json()) as { form: { id: string; slug: string; definition: Record<string, unknown> } };
  const patch: Record<string, unknown> = { status: 'published', settings: { partials: o.partials, mode: o.mode ?? 'conversational' } };
  if (o.welcome) patch.definition = { ...form.definition, welcome: { enabled: true, title: 'Hello', description: '', button: 'Start' } };
  const res = await request.patch(`/api/forms/${form.id}`, { data: patch });
  expect(res.ok(), await res.text()).toBe(true);
  return { id: form.id, slug: form.slug };
}

const partialRows = async (formId: string) =>
  (await sql("SELECT answers FROM forms_responses WHERE form_id = ? AND status = 'partial'", [formId])).map((r) => JSON.parse(String(r.answers)) as Record<string, unknown>);
const completedCount = async (formId: string) => Number((await sql("SELECT COUNT(*) AS n FROM forms_responses WHERE form_id = ? AND status = 'completed'", [formId]))[0].n);
const savedPartial = (p: Page) => p.waitForResponse((r) => r.url().includes('/api/forms/public/partial') && r.request().method() === 'POST');
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test('Forms parciales: de a una sin bienvenida, tildar después, recargar, verla como miembro y enviar', async ({ page, browser, baseURL, request }, info) => {
  test.setTimeout(180_000);
  const form = await makeForm(request, { partials: true });
  const visitor = await browser.newContext({ baseURL });
  const v = await visitor.newPage();
  await v.setViewportSize({ width: 390, height: 844 });
  try {
    await v.goto(`/en/f/${form.slug}`, { waitUntil: 'networkidle' });
    await expect(v.getByRole('heading', { name: /What is your name/ })).toBeVisible();
    const box = v.getByTestId('fr-partial-consent');
    await expect(box).toBeVisible();
    await expect(box).not.toBeChecked();
    // La fila de la casilla es un blanco de toque de 40 px y no hay scroll de costado.
    const label = v.locator('label.fr-partial');
    expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    expect(await noSideScroll(v)).toBeLessThanOrEqual(0);
    await info.attach('runner-consent-390', { body: await v.screenshot(), contentType: 'image/png' });

    // Contestar sin tildar: no se guarda nada en el servidor.
    await v.keyboard.type('Ana');
    await v.keyboard.press('Enter');
    await expect(v.getByRole('heading', { name: /What is your email/ })).toBeVisible();
    // La casilla sigue en la segunda pregunta (antes solo estaba en la primera).
    await expect(box).toBeVisible();
    expect(await partialRows(form.id)).toEqual([]);

    // Tildar después de contestar guarda lo que ya había.
    let saved = savedPartial(v);
    await box.check();
    expect((await saved).ok()).toBe(true);
    await expect.poll(async () => (await partialRows(form.id)).map((a) => a.q_name)).toEqual(['Ana']);

    // Seguir contestando actualiza la misma fila.
    saved = savedPartial(v);
    await v.getByRole('textbox').first().fill('ana@example.com');
    expect((await saved).ok()).toBe(true);
    await expect.poll(async () => (await partialRows(form.id)).map((a) => a.q_email)).toEqual(['ana@example.com']);

    // Miembro del workspace: Respuestas › Parciales la muestra.
    await page.goto(`/en/app/forms/${form.id}/responses?status=partial`, { waitUntil: 'networkidle' });
    await expect(page.locator('table.fm-responses tbody tr')).toHaveCount(1);
    await expect(page.locator('table.fm-responses tbody')).toContainText('Ana');

    // Recargar: retomar, volver a tildar y seguir en la misma fila (el token no se pierde).
    await v.reload({ waitUntil: 'networkidle' });
    await v.getByRole('button', { name: 'Continue' }).click();
    saved = savedPartial(v);
    await v.getByTestId('fr-partial-consent').check();
    expect((await saved).ok()).toBe(true);
    expect(await partialRows(form.id)).toHaveLength(1);

    // Retomar lleva a la primera sin contestar. Terminar: la parcial se reemplaza por la respuesta completa.
    await expect(v.getByRole('heading', { name: /How can we help/ })).toBeVisible();
    await v.getByRole('textbox').first().fill('Hi there');
    await v.getByRole('button', { name: 'Submit' }).click();
    await expect(v.getByRole('heading', { name: /Thanks, Ana/ })).toBeVisible({ timeout: 20_000 });
    await expect.poll(() => completedCount(form.id)).toBe(1);
    expect(await partialRows(form.id)).toEqual([]);

    // La pestaña Parciales vacía, con el ajuste prendido, explica la casilla (sin el aviso de apagado).
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('table.fm-responses')).toHaveCount(0);
    await expect(page.locator(`a[href$="/app/forms/${form.id}?tab=settings"]`)).toHaveCount(0);
  } finally {
    await visitor.close();
  }
});

test('Forms parciales: con bienvenida y en la página clásica; destildar borra', async ({ browser, baseURL, request }) => {
  test.setTimeout(150_000);
  const visitor = await browser.newContext({ baseURL });
  try {
    // De a una con bienvenida: la casilla está en la bienvenida y sigue en las preguntas.
    const welcome = await makeForm(request, { partials: true, welcome: true });
    const w = await visitor.newPage();
    await w.goto(`/en/f/${welcome.slug}`, { waitUntil: 'networkidle' });
    await expect(w.getByRole('heading', { name: 'Hello' })).toBeVisible();
    await w.getByTestId('fr-partial-consent').check();
    await w.getByRole('button', { name: 'Start' }).click();
    await expect(w.getByRole('heading', { name: /What is your name/ })).toBeVisible();
    await expect(w.getByTestId('fr-partial-consent')).toBeChecked();
    const saved = savedPartial(w);
    await w.keyboard.type('Bruno');
    expect((await saved).ok()).toBe(true);
    await expect.poll(async () => (await partialRows(welcome.id)).map((a) => a.q_name)).toEqual(['Bruno']);
    await w.close();

    // Página clásica: la casilla arriba; sin tildar, el guardado del navegador corre pero no el del servidor.
    const classic = await makeForm(request, { partials: true, mode: 'classic' });
    const c = await visitor.newPage();
    const posts: string[] = [];
    c.on('request', (r) => {
      if (r.url().includes('/api/forms/public/partial')) posts.push(r.postData() ?? '');
    });
    await c.goto(`/en/f/${classic.slug}`, { waitUntil: 'networkidle' });
    const box = c.getByTestId('fr-partial-consent');
    await expect(box).toBeVisible();
    await c.locator('[data-q="q_name"] input').fill('Carla');
    await expect.poll(() => c.evaluate((slug) => window.localStorage.getItem(`zs-form:${slug}`) ?? '', classic.slug)).toContain('Carla');
    expect(posts).toEqual([]);
    expect(await partialRows(classic.id)).toEqual([]);

    // Tildar guarda; destildar la borra del servidor.
    const first = savedPartial(c);
    await box.check();
    expect((await first).ok()).toBe(true);
    await expect.poll(async () => (await partialRows(classic.id)).length).toBe(1);
    const withdrawn = savedPartial(c);
    await box.uncheck();
    expect((await withdrawn).ok()).toBe(true);
    expect(JSON.parse(posts[posts.length - 1])).toMatchObject({ withdraw: true });
    await expect.poll(async () => (await partialRows(classic.id)).length).toBe(0);
    // Seguir escribiendo sin la casilla no vuelve a guardar.
    const before = posts.length;
    await c.locator('[data-q="q_email"] input').fill('carla@example.com');
    await expect.poll(() => c.evaluate((slug) => window.localStorage.getItem(`zs-form:${slug}`) ?? '', classic.slug)).toContain('carla@example.com');
    expect(posts.length).toBe(before);
  } finally {
    await visitor.close();
  }
});

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

test('Forms parciales apagadas: la pestaña lo dice y lleva al ajuste, en los cinco aspectos', async ({ browser, baseURL, page, request }, info) => {
  test.setTimeout(240_000);
  const form = await makeForm(request, { partials: false });
  // El enlace lleva a Ajustes del form, con la casilla de parciales.
  await page.goto(`/en/app/forms/${form.id}/responses?status=partial`, { waitUntil: 'networkidle' });
  const link = page.locator(`a[href$="/app/forms/${form.id}?tab=settings"]`);
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.locator('#fm-tab-settings')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('checkbox', { name: /partial responses/i })).not.toBeChecked();

  try {
    for (const look of LOOKS) {
      await switchLook(page, look);
      for (const [theme, width] of [
        ['light', 1280],
        ['dark', 390],
      ] as const) {
        const context = await browser.newContext({ baseURL });
        await context.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        const p = await context.newPage();
        const errors: string[] = [];
        p.on('pageerror', (e) => errors.push(e.message));
        await p.setViewportSize({ width, height: 900 });
        await p.goto(`/en/app/forms/${form.id}/responses?status=partial`, { waitUntil: 'networkidle' });
        await expect(p.locator('html')).toHaveAttribute('data-look', look);
        const cta = p.locator(`a[href$="/app/forms/${form.id}?tab=settings"]`);
        await expect(cta).toBeVisible();
        expect(await noSideScroll(p)).toBeLessThanOrEqual(0);
        await info.attach(`partials-off-${look}-${theme}-${width}`, { body: await p.screenshot(), contentType: 'image/png' });
        expect(errors).toEqual([]);
        await context.close();
      }
    }
  } finally {
    await switchLook(page, 'current');
  }
});
