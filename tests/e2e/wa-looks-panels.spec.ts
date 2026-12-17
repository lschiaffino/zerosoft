import { expect, test, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Los paneles del chat siguen el aspecto (Lines, con el WhatsApp falso): con Líneas y con Clásico el panel de
 * emojis tiene el borde, la esquina y la sombra de los menús del chat (antes, su recuadro gris de WhatsApp en
 * cualquier aspecto), y Esc lo cierra. En Clásico, los segmentos de Ajustes › Visualización son una sola placa:
 * solo las esquinas de afuera redondeadas. Cuenta propia: el aspecto se cambia en la cuenta y no toca al resto.
 *
 * Nombres, números y textos inventados.
 */

test.describe.configure({ timeout: 300_000 });

ownWorkspace('wa-looks-panels');

const uid = () => Math.random().toString(36).slice(2, 8);

async function chatId(page: Page): Promise<string> {
  const request = page.request;
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Aspectos ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const from = `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}5`;
  const jid = `${from}@s.whatsapp.net`;
  const res = await request.post(new URL(webhookUrl).pathname, {
    data: { events: [{ type: 'message', chatId: jid, isGroup: false, fromMe: false, senderPhone: from, senderName: `Paula ${uid()}`, providerMessageId: `lp-${uid()}`, body: 'Hola', timestamp: new Date().toISOString() }] },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const db = e2eDb();
  try {
    const { rows } = await db.execute({ sql: 'SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', args: [numberId, jid] });
    return String(rows[0].id);
  } finally {
    db.close();
  }
}

const box = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => {
    const s = getComputedStyle(el);
    return { radius: s.borderTopLeftRadius, right: s.borderTopRightRadius, border: s.borderTopWidth, shadow: s.boxShadow };
  });

test('Lines: el panel de emojis y los segmentos de Ajustes siguen los aspectos Líneas y Clásico', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const id = await chatId(page);
  try {
    for (const [look, radius] of [
      ['lines', '2px'],
      ['classic', '12px'],
    ] as const) {
      expect((await page.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      await page.goto(`/en/app/lines/inbox/${id}`, { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const thread = page.locator('.wa-thread');
      await expect(thread.locator('.gr-msg').first()).toBeVisible({ timeout: 45_000 });
      await thread.getByRole('button', { name: 'Emoji', exact: true }).click();
      const panel = page.locator('.wa-emoji');
      await expect(panel).toBeVisible();
      const s = await box(page, '.wa-emoji');
      expect(s.radius).toBe(radius);
      expect(s.border).toBe('1px');
      if (look === 'lines') expect(s.shadow).toBe('none');
      else expect(s.shadow).not.toBe('none');
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
    }

    // Retro: el panel es una ventana cuadrada y sus pestañas y su buscador también (antes quedaban redondeados).
    // En cada aspecto no-default, el ítem marcado del menú de un mensaje lleva la esquina de ítem del aspecto
    // (antes, 8px fijos: una pastilla redondeada dentro del menú cuadrado de Retro).
    for (const [look, item] of [
      ['lines', '2px'],
      ['classic', '8px'],
      ['retro', '0px'],
    ] as const) {
      expect((await page.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      await page.goto(`/en/app/lines/inbox/${id}`, { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      const thread = page.locator('.wa-thread');
      const msg = thread.locator('.gr-msg').first();
      await expect(msg).toBeVisible({ timeout: 45_000 });
      if (look === 'retro') {
        await thread.getByRole('button', { name: 'Emoji', exact: true }).click();
        const panel = page.locator('.wa-emoji');
        await expect(panel).toBeVisible();
        expect((await box(page, '.wa-emoji')).radius).toBe('0px');
        expect((await box(page, '.wa-emoji .wa-xp-tabs [role="tab"]')).radius).toBe('0px');
        expect((await box(page, '.wa-emoji .wa-emoji-search')).radius).toBe('0px');
        await page.keyboard.press('Escape');
        await expect(panel).toBeHidden();
      }
      await msg.hover();
      await msg.getByRole('button', { name: 'More actions' }).click();
      const menu = page.getByRole('menu');
      await expect(menu).toBeVisible();
      expect((await box(page, '[role="menu"] [role="menuitem"]')).radius).toBe(item);
      await page.keyboard.press('Escape');
      await expect(menu).toBeHidden();
    }

    // Clásico: los segmentos de Visualización van pegados, con esquina solo afuera. (El recorrido de arriba
    // termina en Retro: se vuelve a Clásico.)
    expect((await page.request.put('/api/profile/look', { data: { look: 'classic' } })).ok()).toBe(true);
    await page.goto('/en/app/lines/settings?tab=appearance', { waitUntil: 'networkidle' });
    await expect(page.locator('html')).toHaveAttribute('data-look', 'classic');
    const seg = page.locator('.wa-display-seg').first().locator('.btn');
    await expect(seg.first()).toBeVisible({ timeout: 45_000 });
    expect(await seg.count()).toBeGreaterThan(2);
    const radii = (i: number) => seg.nth(i).evaluate((el) => [getComputedStyle(el).borderTopLeftRadius, getComputedStyle(el).borderTopRightRadius]);
    expect(await radii(0)).toEqual(['8px', '0px']);
    expect(await radii(1)).toEqual(['0px', '0px']);
    expect((await radii((await seg.count()) - 1))[1]).toBe('8px');
    expect(errors).toEqual([]);
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});

/** Contraste WCAG entre dos colores `rgb(...)` de getComputedStyle. */
function contrast(a: string, b: string): number {
  const lum = (c: string) => {
    const [r, g, bl] = (c.match(/[\d.]+/g) ?? ['0', '0', '0']).slice(0, 3).map((v) => {
      const s = Number(v) / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('Lines: las iniciales del avatar grande del panel de detalles se leen sobre su color, en cada aspecto y en oscuro', async ({ page }) => {
  // Antes heredaban el gris del número de teléfono (.wa-details-head span): gris sobre malva, casi ilegible.
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const id = await chatId(page);
  const baseURL = test.info().project.use.baseURL as string;
  await page.context().addCookies([{ name: 'zs_theme', value: 'dark', url: baseURL }]);
  await page.setViewportSize({ width: 1500, height: 900 });
  try {
    for (const look of ['current', 'classic', 'liquid'] as const) {
      expect((await page.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      await page.goto(`/en/app/lines/inbox/${id}`, { waitUntil: 'networkidle' });
      await expect(page.locator('html')).toHaveAttribute('data-look', look);
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
      const toggle = page.getByRole('button', { name: 'Details', exact: true });
      await expect(toggle).toBeVisible({ timeout: 45_000 });
      // Desde 1440px el panel va al costado y abierto; si quedó escondido, el botón lo muestra.
      await expect(async () => {
        if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
        await expect(toggle).toHaveAttribute('aria-expanded', 'true', { timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
      const avatar = page.getByRole('complementary', { name: 'Details' }).locator('.wa-avatar').first();
      await expect(avatar).toBeVisible();
      await expect(avatar).not.toHaveText('');
      const { color, background } = await avatar.evaluate((el) => ({ color: getComputedStyle(el).color, background: getComputedStyle(el).backgroundColor }));
      // Texto grande (30px): 3:1 como mínimo. Blanco, como las iniciales de la lista.
      expect(color, look).toBe('rgb(255, 255, 255)');
      expect(contrast(color, background), `${look}: ${color} sobre ${background}`).toBeGreaterThanOrEqual(3);
    }
    expect(errors).toEqual([]);
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});

test('Lines: quién reaccionó sigue los aspectos Líquido y Retro, en cuadro (1280) y en hoja (390)', async ({ page }) => {
  // Antes el cuadro y la hoja quedaban con el gris, la esquina de 16px y los filtros en píldora de WhatsApp en
  // Líquido y en Retro (Líneas y Clásico ya seguían al aspecto). El componente y el CSS son los mismos en Inbox.
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  const request = page.request;
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Reacciones ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id: numberId } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${numberId}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${numberId}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${numberId}`)).json()) as { webhookUrl: string };
  const tag = uid();
  const gid = `1203630${Math.floor(1e8 + Math.random() * 8e8)}@g.us`;
  const from = `54911${Math.floor(1_000_000 + Math.random() * 8_999_999)}5`;
  const msgId = `lp-rx-${tag}`;
  const res = await request.post(new URL(webhookUrl).pathname, {
    data: {
      events: [
        { type: 'message', chatId: gid, isGroup: true, chatName: `Grupo ${tag}`, fromMe: false, senderPhone: from, senderName: `Paula ${tag}`, providerMessageId: msgId, body: 'Hola', timestamp: new Date().toISOString() },
        { type: 'reaction', chatId: gid, targetProviderMessageId: msgId, emoji: '❤️', senderPhone: from, senderName: `Paula ${tag}`, fromMe: false },
      ],
    },
  });
  expect(res.ok(), await res.text()).toBe(true);
  const db = e2eDb();
  let id = '';
  try {
    const { rows } = await db.execute({ sql: 'SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', args: [numberId, gid] });
    id = String(rows[0].id);
  } finally {
    db.close();
  }
  try {
    for (const look of ['liquid', 'retro'] as const) {
      expect((await page.request.put('/api/profile/look', { data: { look } })).ok()).toBe(true);
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: width < 500 ? 844 : 800 });
        await page.goto(`/en/app/lines/inbox/${id}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html')).toHaveAttribute('data-look', look);
        const chip = page.getByTestId('wa-reactions-chip').first();
        await expect(chip).toBeVisible({ timeout: 45_000 });
        await chip.click();
        const pop = page.getByTestId('wa-reactions-popover');
        await expect(pop).toBeVisible();
        if (width < 500) await expect(pop).toHaveClass(/is-sheet/);
        const s = await pop.evaluate((el) => {
          const c = getComputedStyle(el);
          const tab = el.querySelector('[role="tab"]');
          return { radius: c.borderTopLeftRadius, blur: c.backdropFilter, shadow: c.boxShadow, tab: tab ? getComputedStyle(tab).borderTopLeftRadius : '' };
        });
        const where = `${look} ${width}`;
        if (look === 'liquid') {
          expect(s.radius, where).toBe('22px');
          expect(s.blur, where).toContain('blur');
          expect(s.tab, where).toBe('6px');
        } else {
          expect(s.radius, where).toBe('0px');
          expect(s.tab, where).toBe('0px');
          expect(s.shadow, where).toContain('inset');
        }
        await page.keyboard.press('Escape');
        await expect(pop).toBeHidden();
      }
    }
    expect(errors).toEqual([]);
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } }).catch(() => null);
  }
});
