import { expect as baseExpect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { switchLook } from './helpers/look';

// Capturas: LOOKS_SHOTS local; en CI quedan en e2e-results/shots (artefacto e2e-results del job).
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'e2e-results/shots' : '');

/**
 * CRM: imágenes pegadas o soltadas en una nota, como en el editor de notas de HubSpot. Se suben para el registro
 * (mismas reglas que las del cuerpo de un email: PNG, JPG, GIF o WebP de hasta 1 MB, la abre quien ve el registro),
 * quedan en la nota guardada y se agregan al editarla. Contactos, empresas, deals y tickets, desde la ficha y desde la
 * vista previa. Un workspace propio por test; nombres inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const PHONE = { width: 390, height: 844 };
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
/** PNG de 1×1. */
const PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const IMAGES = '/api/crm/emails/images';

test.describe.configure({ timeout: 180_000 });
const expect = baseExpect.configure({ timeout: 20_000 });

async function ok<T>(res: Promise<{ ok(): boolean; text(): Promise<string>; json(): Promise<unknown> }>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBe(true);
  return (await r.json()) as T;
}

async function workspace(browser: Browser, baseURL: string, label: string, phone = false) {
  const tag = uid();
  const ctx = await browser.newContext({
    baseURL,
    viewport: phone ? PHONE : { width: 1280, height: 900 },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `${label}-${tag}@crm-noteimg-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Note image ${label}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `Img ${tag}` } }));
  const ticket = await ok<{ id: string }>(ctx.request.post('/api/crm/tickets', { data: { name: `Ticket ${tag}` } }));
  const lead = await ok<{ id: string }>(ctx.request.post('/api/crm/leads', { data: { name: `Lead ${tag}` } }));
  return { ctx, tag, contact, ticket, lead };
}

/** Pega un archivo en el editor como lo hace el portapapeles (una captura de pantalla). */
async function pasteFile(editor: Locator, file: { name: string; type: string; b64: string }) {
  await editor.evaluate((el, f) => {
    const bytes = Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0));
    const data = new DataTransfer();
    data.items.add(new File([bytes], f.name, { type: f.type }));
    (el as HTMLElement).focus();
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }, file);
}

const png = (name = 'capture.png') => ({ name, type: 'image/png', b64: PNG_B64 });

/** ¿La imagen cargó de verdad (no el ícono de imagen rota)? */
const loaded = (el: Element) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0;

const panel = (page: Page) => page.getByTestId('record-panel-activity');
const uploadDone = (page: Page) => page.waitForResponse((r) => r.url().endsWith(IMAGES) && r.request().method() === 'POST');

async function openNoteComposer(page: Page) {
  await panel(page).getByTestId('timeline-tab-note').click();
  await panel(page).getByTestId('timeline-create-note').click();
  const composer = panel(page).getByTestId('timeline-composer');
  const editor = composer.getByTestId('timeline-note-editor');
  await expect(editor).toBeFocused();
  return { composer, editor };
}

test('contacto: una captura pegada queda en la nota, se ve al recargar y se suma otra al editarla', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'contact');
  const page = await ws.ctx.newPage();
  try {
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity`, { waitUntil: 'networkidle' });
    const { composer, editor } = await openNoteComposer(page);
    await editor.pressSequentially(`Whiteboard ${ws.tag} `);
    const up = uploadDone(page);
    await pasteFile(editor, png());
    expect((await up).status()).toBe(201);
    await expect.poll(() => editor.locator('img').evaluate(loaded)).toBe(true);

    const posted = page.waitForResponse((r) => r.url().endsWith('/api/crm/activities') && r.request().method() === 'POST');
    await composer.getByTestId('timeline-composer-submit').click();
    const res = await posted;
    expect(res.status()).toBe(201);
    const saved = (await res.json()) as { id: string; body: string; body_format: string };
    expect(saved.body_format).toBe('md');
    expect(saved.body).toMatch(/!\[[^\]]*\]\(\/api\/files\/[\w-]+\/capture\.png\)/);

    const card = () => panel(page).getByTestId('crm-timeline-item').filter({ hasText: `Whiteboard ${ws.tag}` });
    await expect.poll(() => card().getByTestId('timeline-item-body').locator('img').evaluate(loaded)).toBe(true);
    await page.reload({ waitUntil: 'networkidle' });
    await expect.poll(() => card().getByTestId('timeline-item-body').locator('img').evaluate(loaded)).toBe(true);

    // Al editar la nota se pega otra: quedan las dos.
    await card().getByTestId('timeline-item-menu').click();
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    const edit = card().getByTestId('timeline-note-edit');
    await expect(edit).toBeFocused();
    await edit.press('ControlOrMeta+End');
    const up2 = uploadDone(page);
    await pasteFile(edit, png('second.png'));
    expect((await up2).status()).toBe(201);
    await expect(edit.locator('img')).toHaveCount(2);
    const patched = page.waitForResponse((r) => r.url().includes(`/api/crm/activities/${saved.id}`) && r.request().method() === 'PATCH');
    await edit.press('ControlOrMeta+Enter');
    expect((await patched).ok()).toBe(true);
    await expect(card().getByTestId('timeline-note-edit')).toHaveCount(0);
    await expect(card().getByTestId('timeline-item-body').locator('img')).toHaveCount(2);
  } finally {
    await ws.ctx.close();
  }
});

test('lo que no es imagen no se sube y avisa; el lead, sin imágenes guardadas para el registro, no sube nada', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'reject');
  const page = await ws.ctx.newPage();
  try {
    await page.goto(`/en/app/crm/tickets/${ws.ticket.id}?tab=activity`, { waitUntil: 'networkidle' });
    const { composer, editor } = await openNoteComposer(page);
    let uploads = 0;
    page.on('request', (r) => {
      if (r.url().endsWith(IMAGES) && r.method() === 'POST') uploads += 1;
    });
    await pasteFile(editor, { name: 'notes.txt', type: 'text/plain', b64: btoa('x') });
    await expect(composer.locator('.form-error')).toBeVisible();
    await expect(editor.locator('img')).toHaveCount(0);
    expect(uploads).toBe(0);
    // En el ticket una imagen sí entra.
    const up = uploadDone(page);
    await pasteFile(editor, png());
    expect((await up).status()).toBe(201);
    await expect(composer.locator('.form-error')).toHaveCount(0);
    await expect.poll(() => editor.locator('img').evaluate(loaded)).toBe(true);

    // Lead: pegar una imagen no la sube (el lead no guarda imágenes propias); la nota sigue escribiéndose.
    await page.goto(`/en/app/crm/leads/${ws.lead.id}?tab=activity`, { waitUntil: 'networkidle' });
    const lead = await openNoteComposer(page);
    uploads = 0;
    await pasteFile(lead.editor, png());
    await lead.editor.pressSequentially(`Lead note ${ws.tag}`);
    await expect(lead.editor).toContainText(`Lead note ${ws.tag}`);
    expect(uploads).toBe(0);
  } finally {
    await ws.ctx.close();
  }
});

test('vista previa: la nota rápida también lleva la imagen pegada', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'preview');
  const page = await ws.ctx.newPage();
  try {
    await page.goto(`/en/app/crm/contacts?q=${ws.tag}`, { waitUntil: 'networkidle' });
    await page.getByTestId('record-name').first().click();
    const preview = page.getByTestId('record-preview');
    await preview.getByTestId('preview-quick-note').click();
    const composer = preview.getByTestId('preview-composer');
    const editor = composer.getByTestId('preview-composer-body');
    await expect(editor).toBeFocused();
    await editor.pressSequentially(`Preview ${ws.tag} `);
    const up = uploadDone(page);
    await pasteFile(editor, png());
    expect((await up).status()).toBe(201);
    await expect.poll(() => editor.locator('img').evaluate(loaded)).toBe(true);
    const posted = page.waitForResponse((r) => r.url().endsWith('/api/crm/activities') && r.request().method() === 'POST');
    await composer.getByTestId('preview-composer-save').click();
    const saved = (await (await posted).json()) as { body: string; body_format: string };
    expect(saved.body_format).toBe('md');
    expect(saved.body).toMatch(/!\[[^\]]*\]\(\/api\/files\/[\w-]+\/capture\.png\)/);
  } finally {
    await ws.ctx.close();
  }
});

test('la nota con imagen en los cinco aspectos a 390 y en 1280, claro y oscuro: sin scroll lateral y la imagen no se sale', async ({ browser, baseURL }) => {
  test.setTimeout(600_000);
  for (const phone of [true, false]) {
    const ws = await workspace(browser, baseURL!, phone ? 'looks390' : 'looks1280', phone);
    try {
      // Una nota con una imagen ya guardada.
      const img = await ok<{ url: string }>(
        ws.ctx.request.post(IMAGES, { multipart: { file: { name: 'wide.png', mimeType: 'image/png', buffer: Buffer.from(PNG_B64, 'base64') }, recordType: 'contact', recordId: ws.contact.id } }),
      );
      await ok(ws.ctx.request.post('/api/crm/activities', { data: { type: 'note', body: `Saved ${ws.tag}\n\n![wide](${img.url})`, bodyFormat: 'md', contactId: ws.contact.id } }));
      const page = await ws.ctx.newPage();
      for (const look of phone ? LOOKS : (['current'] as const)) {
        for (const theme of ['light', 'dark'] as const) {
          await switchLook(page, look, ws.ctx.request);
          await ws.ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
          await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity`, { waitUntil: 'networkidle' });
          await expect(page.locator('html')).toHaveAttribute('data-look', look);
          const shown = panel(page).getByTestId('crm-timeline-item').filter({ hasText: `Saved ${ws.tag}` }).getByTestId('timeline-item-body').locator('img');
          await expect.poll(() => shown.evaluate(loaded), `${look} ${theme}: la imagen de la nota no carga`).toBe(true);
          const { editor } = await openNoteComposer(page);
          const up = uploadDone(page);
          await pasteFile(editor, png());
          expect((await up).status(), `${look} ${theme}`).toBe(201);
          await expect.poll(() => editor.locator('img').evaluate(loaded), `${look} ${theme}: la imagen pegada no carga`).toBe(true);
          const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
          expect(view.scroll, `${look} ${theme}: la página scrollea de costado`).toBeLessThanOrEqual(view.client);
          for (const el of [shown, editor.locator('img')]) {
            const box = (await el.boundingBox())!;
            expect(box.x + box.width, `${look} ${theme}: la imagen se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
          }
          if (SHOTS && (look === 'current' || look === 'retro')) await page.screenshot({ path: `${SHOTS}/crm-note-image-${phone ? 390 : 1280}-${look}-${theme}.png`, fullPage: false });
        }
      }
    } finally {
      await ws.ctx.close();
    }
  }
});
