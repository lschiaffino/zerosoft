import { expect as baseExpect, test, type APIResponse, type Browser, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { switchLook } from './helpers/look';
import { PHONE, setTheme } from './responsive-audit';

// Capturas: LOOKS_SHOTS local; en CI quedan en e2e-results/shots (artefacto e2e-results del job).
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'e2e-results/shots' : '');

/**
 * CRM: "Enviar más tarde" en el email de la vista previa (el panel lateral), como en el timeline de la ficha. Se
 * elige una opción rápida o una fecha y hora, el email queda programado (no sale) y aparece en "Emails programados"
 * de la ficha, donde se cancela. Una hora que no sirve se avisa antes de mandar nada. Cada test usa un workspace
 * propio; nombres y direcciones inventados.
 */
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

test.describe.configure({ timeout: 180_000 });
const expect = baseExpect.configure({ timeout: 20_000 });

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function count(statement: string, args: string[]): Promise<number> {
  const db = e2eDb();
  try {
    return Number((await db.execute({ sql: statement, args })).rows[0]?.n ?? 0);
  } finally {
    db.close();
  }
}

async function workspace(browser: Browser, baseURL: string, label: string, phone = false) {
  const tag = uid();
  const ctx = await browser.newContext({
    baseURL,
    viewport: phone ? PHONE : { width: 1280, height: 900 },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `${label}-${tag}@crm-preview-later-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Preview later ${label}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const contactEmail = `ana-${tag}@client-e2e.test`;
  const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `Later ${tag}`, email: contactEmail } }));
  return { ctx, tag, contact, contactEmail };
}

/** Abre el email rápido de la vista previa ya abierta. */
async function quickEmail(page: Page) {
  const preview = page.getByTestId('record-preview');
  await expect(preview.getByTestId('preview-quick-email')).toBeVisible();
  // El panel entra deslizándose: se sigue cuando terminó.
  await preview.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished.catch(() => null))));
  await preview.getByTestId('preview-quick-email').click();
  const composer = preview.getByTestId('preview-composer');
  await expect(composer).toBeVisible();
  return { preview, composer };
}

/** Abre la vista previa del contacto desde la tabla y el email rápido. */
async function openEmail(page: Page, tag: string) {
  await page.goto(`/en/app/crm/contacts?q=${tag}`, { waitUntil: 'networkidle' });
  await page.getByTestId('record-name').first().click();
  return quickEmail(page);
}

/** En el teléfono el nombre de la tabla lleva a la ficha: la vista previa se abre desde la tarjeta de un deal del board. */
async function openDealEmail(page: Page, pipelineId: string, name: string) {
  await page.goto(`/en/app/crm/deals?pipeline=${pipelineId}`, { waitUntil: 'networkidle' });
  const card = page.locator('.kb-card', { hasText: name });
  await card.scrollIntoViewIfNeeded();
  const box = (await card.boundingBox())!;
  // Click en la tarjeta (no en el nombre, que lleva a la ficha).
  await card.click({ position: { x: box.width - 12, y: box.height - 8 } });
  await expect(page.getByTestId('record-preview').getByRole('heading', { name })).toBeVisible();
  return quickEmail(page);
}

/** Un datetime-local (hora del navegador) a tantos minutos de ahora. */
async function localInputIn(page: Page, minutes: number): Promise<string> {
  return page.evaluate((m) => {
    const d = new Date(Date.now() + m * 60_000);
    d.setSeconds(0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  }, minutes);
}

test('desde la vista previa se programa un email: no sale, queda en los programados de la ficha y se cancela', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'quick');
  const page = await ws.ctx.newPage();
  try {
    const { preview, composer } = await openEmail(page, ws.tag);
    const when = composer.getByTestId('preview-composer-when');
    const save = composer.getByTestId('preview-composer-save');
    // Por defecto sale ya, como siempre.
    await expect(when).toHaveValue('now');
    await expect(save).toHaveText('Send');
    await expect(composer.getByTestId('preview-composer-send-hint')).toHaveCount(0);

    const subject = `Later ${ws.tag}`;
    await composer.getByTestId('preview-composer-subject').fill(subject);
    await composer.getByTestId('preview-composer-body').fill('See you at the demo.');
    await when.selectOption('tomorrowMorning');
    await expect(composer.getByTestId('preview-composer-send-hint')).toContainText('Sends');
    await expect(save).toHaveText('Schedule email');

    // Una fecha a elección en el pasado se avisa y no manda nada.
    await when.selectOption('custom');
    await expect(composer.getByTestId('preview-composer-send-hint')).toHaveCount(0);
    await composer.getByTestId('preview-composer-send-at').fill(await localInputIn(page, -30));
    let posts = 0;
    page.on('request', (r) => {
      if (r.url().endsWith('/api/crm/emails') && r.method() === 'POST') posts++;
    });
    await save.click();
    await expect(composer.getByRole('alert')).toHaveText('Pick a time at least a minute from now.');
    expect(posts).toBe(0);
    // Sin fecha también.
    await composer.getByTestId('preview-composer-send-at').fill('');
    await save.click();
    await expect(composer.getByRole('alert')).toHaveText('That date and time is not valid.');
    expect(posts).toBe(0);

    // Con una hora que sirve queda programado.
    await composer.getByTestId('preview-composer-send-at').fill(await localInputIn(page, 90));
    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await save.click();
    const res = await sent;
    expect(res.status()).toBe(201);
    const data = (await res.json()) as { scheduled?: { sendAt: string } };
    expect(data.scheduled?.sendAt).toBeTruthy();
    const ahead = new Date(data.scheduled!.sendAt).getTime() - Date.now();
    expect(ahead).toBeGreaterThan(80 * 60_000);
    expect(ahead).toBeLessThan(100 * 60_000);
    await expect(composer).toBeHidden();
    await expect(preview.locator('.preview-notice')).toContainText('Scheduled for');
    // No salió: no hay email en la actividad, sí uno programado.
    expect(await count('SELECT COUNT(*) AS n FROM crm_emails WHERE subject = ?', [subject])).toBe(0);
    expect(await count("SELECT COUNT(*) AS n FROM crm_scheduled_emails WHERE subject = ? AND status = 'scheduled'", [subject])).toBe(1);

    // El aviso lleva a la actividad de la ficha, donde está el programado y se cancela.
    await preview.locator('.preview-notice a').click();
    await page.waitForURL(new RegExp(`/crm/contacts/${ws.contact.id}`));
    const list = page.getByTestId('crm-scheduled-emails');
    await expect(list.getByTestId('crm-scheduled-email')).toHaveCount(1);
    await expect(list).toContainText(subject);
    await list.getByTestId('crm-scheduled-email-cancel').click();
    await expect(page.getByTestId('crm-scheduled-email')).toHaveCount(0);
    expect(await count("SELECT COUNT(*) AS n FROM crm_scheduled_emails WHERE subject = ? AND status = 'scheduled'", [subject])).toBe(0);

    // Al volver a abrir el email de la vista previa, la opción vuelve a "ya"; y Esc cierra el composer, no el panel.
    const again = await openEmail(page, ws.tag);
    await expect(again.composer.getByTestId('preview-composer-when')).toHaveValue('now');
    await again.composer.getByTestId('preview-composer-when').selectOption('mondayMorning');
    await again.composer.getByTestId('preview-composer-subject').focus();
    await page.keyboard.press('Escape');
    await expect(again.composer).toBeHidden();
    await expect(again.preview).toBeVisible();
    await again.preview.getByTestId('preview-quick-email').click();
    await expect(again.preview.getByTestId('preview-composer-when')).toHaveValue('now');
  } finally {
    await ws.ctx.close();
  }
});

test('enviar más tarde en la vista previa, en los cinco aspectos a 390, claro y oscuro: 40px y sin scroll de costado', async ({ browser, baseURL }) => {
  test.setTimeout(900_000);
  const ws = await workspace(browser, baseURL!, 'looks', true);
  try {
    const page = await ws.ctx.newPage();
    type Pipeline = { id: string; stages: Array<{ id: string; is_won: number; is_lost: number }> };
    let pipes = (await ok<{ rows: Pipeline[] }>(ws.ctx.request.get('/api/crm/pipelines'))).rows;
    if (!pipes.length) {
      const made = await ok<{ id: string }>(ws.ctx.request.post('/api/crm/pipelines', { data: { name: `Later ${ws.tag}` } }));
      for (const stage of ['Intro', 'Demo']) await ok(ws.ctx.request.post(`/api/crm/pipelines/${made.id}/stages`, { data: { name: stage } }));
      pipes = (await ok<{ rows: Pipeline[] }>(ws.ctx.request.get('/api/crm/pipelines'))).rows;
    }
    const pipe = pipes[0];
    const dealName = `Later deal ${ws.tag}`;
    await ok(ws.ctx.request.post('/api/crm/deals', { data: { name: dealName, pipelineId: pipe.id, stageId: pipe.stages.filter((st) => !st.is_won && !st.is_lost)[0].id, amount: 100 } }));
    for (const [look, theme] of LOOKS.flatMap((l) => [[l, 'light'], [l, 'dark']] as const)) {
      await switchLook(page, look, ws.ctx.request);
      await setTheme(ws.ctx, baseURL!, theme);
      const { preview, composer } = await openDealEmail(page, pipe.id, dealName);
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const label = `${look} ${theme}`;
      const when = composer.getByTestId('preview-composer-when');
      await when.selectOption('tomorrowAfternoon');
      await expect(composer.getByTestId('preview-composer-send-hint')).toBeVisible();
      await when.selectOption('custom');
      const at = composer.getByTestId('preview-composer-send-at');
      await expect(at).toBeVisible();
      await at.scrollIntoViewIfNeeded();
      const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(view.scroll, `${label}: scrollea de costado`).toBeLessThanOrEqual(view.client);
      const pbox = (await preview.boundingBox())!;
      for (const [name, el] of [['la opción', when], ['la fecha', at], ['Programar', composer.getByTestId('preview-composer-save')]] as const) {
        const box = (await el.boundingBox())!;
        expect(box.height, `${label}: ${name} mide menos de 40px`).toBeGreaterThanOrEqual(39.5);
        expect(box.x, `${label}: ${name} se sale por la izquierda`).toBeGreaterThanOrEqual(pbox.x - 0.5);
        expect(box.x + box.width, `${label}: ${name} se sale por la derecha`).toBeLessThanOrEqual(Math.min(view.client, pbox.x + pbox.width) + 0.5);
      }
      await expect(composer.getByTestId('preview-composer-save')).toHaveText('Schedule email');
      if (SHOTS && (look === 'current' || look === 'retro')) await page.screenshot({ path: `${SHOTS}/crm-preview-send-later-${look}-${theme}.png` });
    }
  } finally {
    await ws.ctx.close();
  }
});
