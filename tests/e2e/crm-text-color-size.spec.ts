import { expect as baseExpect, test, type Browser, type Locator } from '@playwright/test';
import { switchLook } from './helpers/look';

// Capturas: LOOKS_SHOTS local; en CI quedan en e2e-results/shots (artefacto e2e-results del job).
const SHOTS = process.env.LOOKS_SHOTS || (process.env.CI ? 'e2e-results/shots' : '');

/**
 * CRM: color, tamaño y tipografía de texto en el editor con barra fija (emails, firma, notas), como el de HubSpot. Se
 * elige el texto, se abre el menú y se elige un valor de una lista corta o un color libre; el email sale con ese estilo.
 * Los menús cierran con Esc y al tocar afuera. Un workspace propio por test; nombres y direcciones inventados.
 */
const uid = () => Math.random().toString(36).slice(2, 8);
const PHONE = { width: 390, height: 844 };
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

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
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `${label}-${tag}@crm-textstyle-e2e.test`, url: baseURL }]);
  await ok(ctx.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: `Text style ${label}`, locale: 'en', apps: ['crm'] } }));
  await ctx.request.post('/api/tours', { data: { kind: 'off', off: true } });
  const contact = await ok<{ id: string }>(ctx.request.post('/api/crm/contacts', { data: { firstName: 'Ana', lastName: `Style ${tag}`, email: `ana-${tag}@client-e2e.test` } }));
  return { ctx, tag, contact };
}

/** Escribe en el editor y deja todo el texto elegido. */
async function typeAndSelect(editor: Locator, text: string) {
  await editor.click();
  await editor.pressSequentially(text);
  await editor.press('ControlOrMeta+A');
}

test('se le da color y tamaño al texto del email, los menús cierran con Esc y afuera, y el email sale con ese estilo', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'mail');
  const page = await ws.ctx.newPage();
  try {
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    const editor = form.getByRole('textbox', { name: 'Body' });
    const bar = form.getByTestId('rte-fixed-toolbar');
    const color = bar.getByRole('button', { name: 'Text color' });
    const size = bar.getByRole('button', { name: 'Text size' });
    const menu = bar.getByTestId('rte-style-menu');
    await expect(color).toBeVisible();
    await expect(size).toBeVisible();

    // El menú abre y cierra: con el mismo botón, con Esc (sin cerrar el composer) y al tocar afuera.
    await typeAndSelect(editor, 'Offer ends Friday');
    await color.click();
    await expect(menu).toBeVisible();
    await expect(color).toHaveAttribute('aria-expanded', 'true');
    await expect(menu.getByRole('menuitem')).toHaveText(['Default', 'Red', 'Orange', 'Green', 'Blue', 'Purple', 'Gray']);
    await color.click();
    await expect(menu).toBeHidden();
    await color.click();
    await menu.getByRole('menuitem', { name: 'Red' }).focus();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(form).toBeVisible();
    await expect(editor).toContainText('Offer ends Friday');
    await size.click();
    await expect(menu.getByRole('menuitem')).toHaveText(['Small', 'Normal', 'Large']);
    await form.getByTestId('timeline-subject').click();
    await expect(menu).toBeHidden();

    // Color y después tamaño sobre el mismo texto.
    await editor.click();
    await editor.press('ControlOrMeta+A');
    await color.click();
    await menu.getByRole('menuitem', { name: 'Red' }).click();
    await expect(menu).toBeHidden();
    await expect(editor.locator('span[data-color="red"]')).toHaveText('Offer ends Friday');
    await editor.press('ControlOrMeta+A');
    await size.click();
    await menu.getByRole('menuitem', { name: 'Large' }).click();
    await expect(editor.locator('span[data-size="large"]')).toContainText('Offer ends Friday');
    // El tamaño no pisa el color que ya tenía.
    await expect(editor.locator('span[data-color="red"]')).toContainText('Offer ends Friday');
    const big = await editor.locator('span[data-size="large"]').first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize) / parseFloat(getComputedStyle(el.closest('[role="textbox"]')!).fontSize));
    expect(big).toBeGreaterThan(1.1);

    // Otro color lo reemplaza (no quedan dos), y Default lo saca.
    await editor.press('ControlOrMeta+A');
    await color.click();
    await menu.getByRole('menuitem', { name: 'Blue' }).click();
    await expect(editor.locator('span[data-color="blue"]')).toContainText('Offer ends Friday');
    await expect(editor.locator('span[data-color="red"]')).toHaveCount(0);
    await expect(editor.locator('span[data-size="large"]')).toContainText('Offer ends Friday');

    // Solo una parte, adentro de un tramo que ya tiene estilo: cambia esa parte
    // y el resto queda como estaba.
    await editor.evaluate((el) => {
      const text = el.querySelector('span[data-color="blue"]')!.firstChild!;
      const range = document.createRange();
      range.setStart(text, 0);
      range.setEnd(text, 5);
      const sel = window.getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
    });
    await color.click();
    await menu.getByRole('menuitem', { name: 'Green' }).click();
    await expect(editor.locator('span[data-color="green"][data-size="large"]')).toHaveText('Offer');
    await expect(editor.locator('span[data-color="blue"][data-size="large"]')).toHaveText(' ends Friday');
    await editor.press('ControlOrMeta+A');
    await color.click();
    await menu.getByRole('menuitem', { name: 'Blue' }).click();
    await expect(editor.locator('span[data-color="green"]')).toHaveCount(0);
    await expect(editor.locator('span[data-color="blue"]')).toHaveText('Offer ends Friday');
    await expect(editor.locator('span[data-size="large"]')).toHaveText('Offer ends Friday');

    const subject = `Styled ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(subject);
    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    const res = await sent;
    expect(res.status()).toBe(201);
    const posted = res.request().postDataJSON() as { body: string };
    expect(posted.body).toContain('Offer ends Friday');
    expect(posted.body).toContain('color=blue');
    expect(posted.body).toContain('size=large');
    // El timeline lo muestra con su color y tamaño, sin la marca a la vista.
    const body = page.locator('.em-thread').filter({ hasText: subject }).getByTestId('email-body-rich');
    await expect(body.locator('.md-color-blue')).toContainText('Offer ends Friday');
    await expect(body.locator('.md-size-large')).toContainText('Offer ends Friday');
    await expect(body).not.toContainText('color=');

    // Default le saca el color a un texto que lo tenía.
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const again = page.locator('form.tl-composer');
    const editor2 = again.getByRole('textbox', { name: 'Body' });
    await typeAndSelect(editor2, 'Plain again');
    await again.getByRole('button', { name: 'Text color' }).click();
    await again.getByTestId('rte-style-menu').getByRole('menuitem', { name: 'Green' }).click();
    await expect(editor2.locator('span[data-color="green"]')).toHaveText('Plain again');
    await editor2.press('ControlOrMeta+A');
    await again.getByRole('button', { name: 'Text color' }).click();
    await again.getByTestId('rte-style-menu').getByRole('menuitem', { name: 'Default' }).click();
    await expect(editor2.locator('span[data-color]')).toHaveCount(0);
    await expect(editor2).toContainText('Plain again');
  } finally {
    await ws.ctx.close();
  }
});

test('la firma guarda el color y el tamaño, y una nota también', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'sig');
  const page = await ws.ctx.newPage();
  try {
    await page.goto('/en/app/crm/settings?tab=integrations', { waitUntil: 'networkidle' });
    const setting = page.getByTestId('crm-email-signature');
    const input = setting.getByTestId('crm-email-signature-input');
    await typeAndSelect(input, 'Rita Seller');
    await setting.getByRole('button', { name: 'Text color' }).click();
    await setting.getByTestId('rte-style-menu').getByRole('menuitem', { name: 'Purple' }).click();
    await expect(input.locator('span[data-color="purple"]')).toHaveText('Rita Seller');
    const patched = page.waitForResponse((r) => r.url().endsWith('/api/crm/email-settings/personal') && r.request().method() === 'PATCH');
    await setting.getByTestId('crm-email-signature-save').click();
    expect((await patched).ok()).toBe(true);
    const saved = await ok<{ signature: string }>(ws.ctx.request.get('/api/crm/email-settings/personal'));
    expect(saved.signature).toBe('[Rita Seller]{color=purple}');
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.getByTestId('crm-email-signature-input').locator('span[data-color="purple"]')).toHaveText('Rita Seller');

    // El composer muestra la firma con su color.
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    await expect(page.locator('form.tl-composer').getByTestId('timeline-email-signature-text').locator('.md-color-purple')).toHaveText('Rita Seller');

    // La API de notas acepta la marca y la lectura no la muestra como texto.
    await ok(ws.ctx.request.post('/api/crm/activities', { data: { type: 'note', contactId: ws.contact.id, body: `Call back [today]{color=red size=large} ${ws.tag}`, bodyFormat: 'md' } }));
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity`, { waitUntil: 'networkidle' });
    const note = page.locator('.md-color-red.md-size-large').filter({ hasText: 'today' });
    await expect(note).toBeVisible();
    await expect(page.getByText('color=red')).toHaveCount(0);
  } finally {
    await ws.ctx.close();
  }
});

test('los menús de color, tamaño y tipografía en los cinco aspectos a 390, claro y oscuro: entran en la pantalla, cada opción mide 40px y nada scrollea de costado', async ({ browser, baseURL }) => {
  test.setTimeout(900_000);
  const ws = await workspace(browser, baseURL!, 'looks', true);
  try {
    const page = await ws.ctx.newPage();
    for (const [look, theme] of LOOKS.flatMap((l) => [[l, 'light'], [l, 'dark']] as const)) {
      await switchLook(page, look, ws.ctx.request);
      await ws.ctx.addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
      await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const form = page.locator('form.tl-composer');
      const bar = form.getByTestId('rte-fixed-toolbar');
      const menu = bar.getByTestId('rte-style-menu');
      for (const name of ['Text color', 'Text size', 'Font']) {
        const button = bar.getByRole('button', { name });
        await button.scrollIntoViewIfNeeded();
        const bbox = (await button.boundingBox())!;
        expect(bbox.height, `${look}: ${name} mide menos de 40px de alto`).toBeGreaterThanOrEqual(39.5);
        expect(bbox.width, `${look}: ${name} mide menos de 40px de ancho`).toBeGreaterThanOrEqual(39.5);
        await button.click();
        await expect(menu).toBeVisible();
        // En Líquido el menú entra con una animación de escala: se mide cuando terminó.
        await menu.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
        const view = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
        expect(view.scroll, `${look}: ${name} hace scrollear de costado`).toBeLessThanOrEqual(view.client);
        const mbox = (await menu.boundingBox())!;
        expect(mbox.x, `${look}: el menú de ${name} se sale por la izquierda`).toBeGreaterThanOrEqual(0);
        expect(mbox.x + mbox.width, `${look}: el menú de ${name} se sale por la derecha`).toBeLessThanOrEqual(view.client + 1);
        for (const item of await menu.getByRole('menuitem').all()) {
          const box = (await item.boundingBox())!;
          expect(box.height, `${look} ${theme}: una opción de ${name} mide menos de 40px`).toBeGreaterThanOrEqual(39.5);
        }
        if (name === 'Text color') {
          // El color libre: el selector, su código y Aplicar, cada uno de 40px y adentro del menú.
          for (const id of ['rte-color-picker', 'rte-color-hex', 'rte-color-apply']) {
            const box = (await menu.getByTestId(id).boundingBox())!;
            expect(box.height, `${look} ${theme}: ${id} mide menos de 40px`).toBeGreaterThanOrEqual(39.5);
            expect(box.x, `${look} ${theme}: ${id} se sale del menú por la izquierda`).toBeGreaterThanOrEqual(mbox.x);
            expect(box.x + box.width, `${look} ${theme}: ${id} se sale del menú por la derecha`).toBeLessThanOrEqual(mbox.x + mbox.width + 1);
          }
          if (SHOTS && (look === 'current' || look === 'liquid')) await page.screenshot({ path: `${SHOTS}/crm-text-color-menu-${look}-${theme}.png` });
        }
        // El fondo del menú tapa lo de atrás (no es transparente).
        const bg = await menu.evaluate((el) => getComputedStyle(el).backgroundColor);
        expect(bg, `${look}: el menú de ${name} no tiene fondo`).not.toMatch(/rgba\(\d+, \d+, \d+, 0\)|transparent/);
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
      }
    }
  } finally {
    await ws.ctx.close();
  }
});

test('un color libre y una tipografía en el email: se eligen, el menú cierra con Esc y afuera, y el email sale con ese estilo', async ({ browser, baseURL }) => {
  const ws = await workspace(browser, baseURL!, 'free');
  const page = await ws.ctx.newPage();
  try {
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const form = page.locator('form.tl-composer');
    const editor = form.getByRole('textbox', { name: 'Body' });
    const bar = form.getByTestId('rte-fixed-toolbar');
    const color = bar.getByRole('button', { name: 'Text color' });
    const font = bar.getByRole('button', { name: 'Font' });
    const menu = bar.getByTestId('rte-style-menu');
    const hex = menu.getByTestId('rte-color-hex');
    const apply = menu.getByTestId('rte-color-apply');

    await typeAndSelect(editor, 'Brand new plan');
    await color.click();
    await expect(menu.getByTestId('rte-custom-color')).toBeVisible();
    // Un código mal escrito no se aplica.
    await hex.fill('#12');
    await expect(apply).toBeDisabled();
    await expect(hex).toHaveAttribute('aria-invalid', 'true');
    // El selector del sistema escribe el código.
    await menu.getByTestId('rte-color-picker').fill('#00aa55');
    await expect(hex).toHaveValue('#00aa55');
    // Esc en el campo cierra el menú y nada más: el composer sigue con su texto.
    await hex.focus();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(form).toBeVisible();
    await expect(editor).toContainText('Brand new plan');
    // Tocar afuera también lo cierra.
    await editor.press('ControlOrMeta+A');
    await color.click();
    await expect(menu).toBeVisible();
    await form.getByTestId('timeline-subject').click();
    await expect(menu).toBeHidden();

    // Se escribe el código y Aplicar: el texto elegido al abrir el menú toma ese color, aunque el foco haya pasado al campo.
    await editor.click();
    await editor.press('ControlOrMeta+A');
    await color.click();
    await hex.fill('#1A73E8');
    await apply.click();
    await expect(menu).toBeHidden();
    const span = editor.locator('span[data-color="#1a73e8"]');
    await expect(span).toHaveText('Brand new plan');
    const [mine, plain] = await span.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el.closest('[role="textbox"]')!).color]);
    expect(mine).not.toBe(plain);
    // Enter en el campo aplica (y no manda el email).
    await editor.press('ControlOrMeta+A');
    await color.click();
    await hex.fill('#aa00aa');
    await hex.press('Enter');
    await expect(menu).toBeHidden();
    await expect(form).toBeVisible();
    await expect(editor.locator('span[data-color="#aa00aa"]')).toHaveText('Brand new plan');
    await expect(editor.locator('span[data-color="#1a73e8"]')).toHaveCount(0);

    // La tipografía, sobre el mismo texto: no pisa el color.
    await editor.press('ControlOrMeta+A');
    await font.click();
    await expect(menu.getByRole('menuitem')).toHaveText(['Default', 'Arial', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS']);
    await menu.getByRole('menuitem', { name: 'Georgia' }).click();
    await expect(menu).toBeHidden();
    const styled = editor.locator('span[data-font="georgia"][data-color="#aa00aa"]');
    await expect(styled).toHaveText('Brand new plan');
    expect(await styled.evaluate((el) => getComputedStyle(el).fontFamily)).toContain('Georgia');

    const subject = `Free style ${ws.tag}`;
    await form.getByTestId('timeline-subject').fill(subject);
    const sent = page.waitForResponse((r) => r.url().endsWith('/api/crm/emails') && r.request().method() === 'POST');
    await form.getByTestId('timeline-composer-submit').click();
    const res = await sent;
    expect(res.status()).toBe(201);
    const posted = res.request().postDataJSON() as { body: string };
    expect(posted.body).toBe('[Brand new plan]{color=#aa00aa font=georgia}');
    // El hilo lo muestra con su color y su tipografía, sin la marca a la vista.
    const body = page.locator('.em-thread').filter({ hasText: subject }).getByTestId('email-body-rich');
    await expect(body.locator('.md-color-custom.md-font-georgia')).toHaveText('Brand new plan');
    await expect(body).not.toContainText('color=');
    await expect(body).not.toContainText('font=');

    // Default le saca la tipografía.
    await page.goto(`/en/app/crm/contacts/${ws.contact.id}?tab=activity&compose=email`, { waitUntil: 'networkidle' });
    const again = page.locator('form.tl-composer');
    const editor2 = again.getByRole('textbox', { name: 'Body' });
    await typeAndSelect(editor2, 'Plain again');
    await again.getByRole('button', { name: 'Font' }).click();
    await again.getByTestId('rte-style-menu').getByRole('menuitem', { name: 'Courier New' }).click();
    await expect(editor2.locator('span[data-font="courier"]')).toHaveText('Plain again');
    await editor2.press('ControlOrMeta+A');
    await again.getByRole('button', { name: 'Font' }).click();
    await again.getByTestId('rte-style-menu').getByRole('menuitem', { name: 'Default' }).click();
    await expect(editor2.locator('span[data-font]')).toHaveCount(0);
    await expect(editor2).toContainText('Plain again');
  } finally {
    await ws.ctx.close();
  }
});
