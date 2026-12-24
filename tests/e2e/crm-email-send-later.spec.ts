import { expect, test, type APIResponse, type Browser, type Page } from '@playwright/test';
import { PHONE, setTheme, settle } from './responsive-audit';

/**
 * CRM: "Enviar más tarde" en el composer de email, como en HubSpot. Se elige una opción rápida o una fecha y hora,
 * el email queda en "Emails programados" de la ficha (solo para quien lo programó) y desde ahí se manda ya, se le
 * cambia la hora o se cancela. El envío a la hora lo hace el cron (tests/unit/crm-email-scheduled.test.ts). Sin Gmail
 * ni Outlook conectados, "Enviar ahora" sale por el remitente del sistema. Cada test usa un workspace propio; nombres
 * y direcciones inventados.
 */

const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json()) as T;
}

async function contextFor(browser: Browser, baseURL: string, email: string, opts: { phone?: boolean; theme?: 'light' | 'dark' } = {}) {
  const ctx = await browser.newContext({
    baseURL,
    viewport: opts.phone ? PHONE : { width: 1280, height: 860 },
    ...(opts.phone ? { hasTouch: true, isMobile: true } : {}),
  });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL }]);
  await setTheme(ctx, baseURL, opts.theme ?? 'light');
  return ctx;
}

async function workspace(browser: Browser, baseURL: string, label: string) {
  const email = `${label}-${uid()}@crm-send-later-e2e.test`;
  const ctx = await contextFor(browser, baseURL, email);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Send later ${label}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const tag = uid();
  const contactEmail = `ana-${tag}@client-e2e.test`;
  const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `Later ${tag}`, email: contactEmail } }));
  return { ctx, email, tag, contact, contactEmail };
}

/** Un datetime-local (hora del navegador) a tantos minutos de ahora. */
async function localInputIn(page: Page, minutes: number): Promise<string> {
  return page.evaluate((m) => {
    const d = new Date(Date.now() + m * 60_000);
    d.setSeconds(0, 0);
    return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  }, minutes);
}

function composer(page: Page) {
  return page.locator('form.tl-composer');
}

function scheduledList(page: Page) {
  return page.getByTestId('crm-scheduled-emails');
}

async function writeEmail(page: Page, subject: string) {
  await page.getByTestId('timeline-subject').fill(subject);
  await composer(page).getByRole('textbox', { name: 'Body' }).fill('Following up on our call.');
}

test('programar con una opción rápida, cambiar la hora y mandarlo ya', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'quick');
  const page = await ws.ctx.newPage();
  try {
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = composer(page);
    await expect(form).toBeVisible();
    // Sin nada programado, la ficha no muestra la sección.
    await expect(scheduledList(page)).toHaveCount(0);
    await expect(form.getByTestId('timeline-email-when')).toHaveValue('now');
    await expect(form.getByTestId('timeline-email-send-hint')).toHaveCount(0);

    const subject = `Quick ${ws.tag}`;
    await writeEmail(page, subject);
    await form.getByTestId('timeline-email-when').selectOption('tomorrowMorning');
    // La hora exacta se ve antes de programar.
    await expect(form.getByTestId('timeline-email-send-hint')).toBeVisible();
    await expect(form.getByTestId('timeline-email-send-at')).toHaveCount(0);

    const posted = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    const res = await posted;
    expect(res.status()).toBe(201);
    const body = (await res.json()) as { scheduled: { id: string; sendAt: string; status: string } };
    expect(body.scheduled.status).toBe('scheduled');
    // Mañana a las 8 en la hora del navegador.
    const expected = await page.evaluate(() => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(8, 0, 0, 0);
      return d.toISOString();
    });
    expect(body.scheduled.sendAt).toBe(expected);
    const request = res.request().postDataJSON() as { sendAt?: string };
    expect(request.sendAt).toBe(expected);

    await expect(form).toHaveCount(0);
    await expect(page.getByTestId('timeline-notice')).toBeVisible();
    const item = scheduledList(page).getByTestId('crm-scheduled-email');
    await expect(item).toHaveCount(1);
    await expect(item).toHaveAttribute('data-status', 'scheduled');
    await expect(item).toContainText(subject);
    await expect(item).toContainText(ws.contactEmail);
    // Todavía no salió: no está en el timeline.
    await expect(page.locator('.em-thread').filter({ hasText: subject })).toHaveCount(0);

    // Sigue ahí al recargar.
    await page.reload({ waitUntil: 'networkidle' });
    await expect(scheduledList(page).getByTestId('crm-scheduled-email')).toHaveCount(1);

    // Cambiar la hora: Esc deja todo como estaba; Guardar la cambia.
    await scheduledList(page).getByTestId('crm-scheduled-email-change').click();
    const time = scheduledList(page).getByTestId('crm-scheduled-email-time');
    await expect(time).toBeFocused();
    await time.press('Escape');
    await expect(time).toHaveCount(0);
    await scheduledList(page).getByTestId('crm-scheduled-email-change').click();
    const twoDays = await localInputIn(page, 2 * 24 * 60);
    await scheduledList(page).getByTestId('crm-scheduled-email-time').fill(twoDays);
    const patched = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails/scheduled') && r.request().method() === 'PATCH');
    await scheduledList(page).getByTestId('crm-scheduled-email-save').click();
    const moved = (await (await patched).json()) as { scheduled: { sendAt: string } };
    expect(moved.scheduled.sendAt).toBe(await page.evaluate((v) => new Date(v).toISOString(), twoDays));
    await expect(scheduledList(page).getByTestId('crm-scheduled-email-notice')).toBeVisible();

    // Mandarlo ya: sale de la lista y aparece en el timeline.
    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails/scheduled') && r.request().method() === 'PATCH');
    await scheduledList(page).getByTestId('crm-scheduled-email-send-now').click();
    expect((await sent).status()).toBe(200);
    await expect(page.locator('.em-thread').filter({ hasText: subject })).toBeVisible();
    await expect(page.getByTestId('crm-scheduled-email')).toHaveCount(0);
  } finally {
    await ws.ctx.close();
  }
});

test('fecha elegida: en el pasado se avisa; una válida se programa y se puede cancelar; nadie más la ve', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'custom');
  const page = await ws.ctx.newPage();
  try {
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = composer(page);
    const subject = `Custom ${ws.tag}`;
    await writeEmail(page, subject);
    await form.getByTestId('timeline-email-when').selectOption('custom');
    const at = form.getByTestId('timeline-email-send-at');
    await expect(at).toBeVisible();

    // Sin fecha: se avisa sin mandar nada.
    let posts = 0;
    page.on('request', (r) => {
      if (r.url().endsWith('/api/crm/emails') && r.method() === 'POST') posts += 1;
    });
    await form.getByTestId('timeline-composer-submit').click();
    await expect(form.locator('.form-error')).toBeVisible();
    expect(posts).toBe(0);

    // En el pasado: tampoco se manda nada, y lo escrito queda.
    await at.fill(await localInputIn(page, -60));
    await form.getByTestId('timeline-composer-submit').click();
    await expect(form.locator('.form-error')).toBeVisible();
    await expect(form.getByTestId('timeline-subject')).toHaveValue(subject);
    expect(posts).toBe(0);
    // El servidor tampoco lo acepta.
    const past = await ws.ctx.request.post('/api/crm/emails', {
      data: { recordType: 'contact', recordId: ws.contact.id, to: ws.contactEmail, subject: 's', body: 'b', sendAt: new Date(Date.now() - 3_600_000).toISOString() },
    });
    expect(past.status()).toBe(400);
    expect(((await past.json()) as { error: string }).error).toBe('send_at_past');

    // Una hora válida se programa.
    await at.fill(await localInputIn(page, 3 * 60));
    const posted = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    expect((await posted).status()).toBe(201);
    const item = scheduledList(page).getByTestId('crm-scheduled-email');
    await expect(item).toHaveCount(1);
    const listed = await ok<{ scheduled: Array<{ id: string; subject: string }> }>(
      ws.ctx.request.get(`/api/crm/emails/scheduled?recordType=contact&recordId=${ws.contact.id}`),
    );
    expect(listed.scheduled.map((s) => s.subject)).toEqual([subject]);
    const id = listed.scheduled[0].id;

    // Otro workspace: no ve la ficha ni puede tocar el email programado.
    const stranger = await workspace(browser, baseURL!, 'stranger');
    try {
      expect((await stranger.ctx.request.get(`/api/crm/emails/scheduled?recordType=contact&recordId=${ws.contact.id}`)).status()).toBe(404);
      expect((await stranger.ctx.request.delete(`/api/crm/emails/scheduled?id=${id}`)).status()).toBe(404);
      expect((await stranger.ctx.request.patch('/api/crm/emails/scheduled', { data: { id, sendNow: true } })).status()).toBe(404);
      const direct = await stranger.ctx.request.post('/api/crm/emails', {
        data: { recordType: 'contact', recordId: ws.contact.id, to: ws.contactEmail, subject: 's', body: 'b', sendAt: new Date(Date.now() + 3_600_000).toISOString() },
      });
      expect(direct.status()).toBe(404);
    } finally {
      await stranger.ctx.close();
    }
    // Pedidos que no sirven.
    expect((await ws.ctx.request.patch('/api/crm/emails/scheduled', { data: { id } })).status()).toBe(400);
    expect((await ws.ctx.request.patch('/api/crm/emails/scheduled', { data: { id, sendAt: 'tomorrow' } })).status()).toBe(400);

    // Cancelar lo saca, y la sección se va.
    const canceled = page.waitForResponse((r) => r.url().includes('/api/crm/emails/scheduled?id=') && r.request().method() === 'DELETE');
    await item.getByTestId('crm-scheduled-email-cancel').click();
    expect((await canceled).status()).toBe(200);
    await expect(page.getByTestId('crm-scheduled-email')).toHaveCount(0);
    await expect(page.locator('.em-thread').filter({ hasText: subject })).toHaveCount(0);
  } finally {
    await ws.ctx.close();
  }
});

test('composer y emails programados en los cinco aspectos, claro y oscuro, a 1280 y 390', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  const ws = await workspace(browser, baseURL!, 'looks');
  // Uno programado con un asunto y un destinatario largos, para ver que nada se salga.
  await ok(
    ws.ctx.request.post('/api/crm/emails', {
      data: {
        recordType: 'contact',
        recordId: ws.contact.id,
        to: `${ws.contactEmail}, someone-with-a-really-long-address-${ws.tag}@client-e2e.test`,
        subject: `A very long subject line for a scheduled email that should be cut instead of pushing the page ${ws.tag}`,
        body: 'Body',
        sendAt: new Date(Date.now() + 5 * 3_600_000).toISOString(),
      },
    }),
  );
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
      await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const where = `${look} ${theme} ${phone ? 390 : 1280}`;
      const form = composer(page);
      await expect(form).toBeVisible();
      await form.getByTestId('timeline-email-when').selectOption('custom');
      await expect(form.getByTestId('timeline-email-send-at')).toBeVisible();
      const item = scheduledList(page).getByTestId('crm-scheduled-email');
      await expect(item).toHaveCount(1);
      await item.getByTestId('crm-scheduled-email-change').click();
      await expect(item.getByTestId('crm-scheduled-email-time')).toBeVisible();

      expect(await form.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${where}: el composer scrollea de costado`).toBe(true);
      expect(await item.evaluate((el) => el.scrollWidth <= el.clientWidth + 1), `${where}: el email programado scrollea de costado`).toBe(true);
      const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(view.scroll, `${where}: la página scrollea de costado`).toBeLessThanOrEqual(view.client);
      const controls = {
        when: form.getByTestId('timeline-email-when'),
        sendAt: form.getByTestId('timeline-email-send-at'),
        submit: form.getByTestId('timeline-composer-submit'),
        time: item.getByTestId('crm-scheduled-email-time'),
        save: item.getByTestId('crm-scheduled-email-save'),
      };
      for (const [name, control] of Object.entries(controls)) {
        const box = (await control.boundingBox())!;
        expect(box, `${where}: ${name} no está a la vista`).toBeTruthy();
        expect(box.x, `${where}: ${name} se sale por la izquierda`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${where}: ${name} se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
      }
      if (phone) {
        for (const name of ['time', 'save'] as const) {
          const box = (await controls[name].boundingBox())!;
          expect(box.height, `${where}: ${name} mide menos de 40px de alto`).toBeGreaterThanOrEqual(39.5);
        }
      }
    } finally {
      await ctx.close();
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
