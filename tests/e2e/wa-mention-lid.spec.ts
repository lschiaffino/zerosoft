import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { waLinkIp } from './helpers/wa-link';

/**
 * Mencionar a quien en un grupo de WhatsApp solo se ve por su lid (sin teléfono a la vista), en Lines e Inbox, con el
 * WhatsApp falso (GROUPS_FAKE=1): "@" lo ofrece con su nombre y sin número, elegirlo escribe "@Nombre", sale como
 * "@<lid>" con "<lid>@lid" en la lista (el falso devuelve los JIDs en el id) y la burbuja muestra el nombre, nunca
 * los dígitos. La lista cierra con Esc y tocando afuera, y en el teléfono entra en la pantalla.
 * Nombres, números y lids inventados. Con WA_MENTION_LID_SHOTS=<carpeta> guarda capturas para la pasada visual.
 */

async function sql(statement: string, args: Array<string | number> = []): Promise<Array<Record<string, unknown>>> {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `54900${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
const lid = () => `7${Math.floor(1e13 + Math.random() * 8.9e13)}`;
const groupId = () => `1203630${Math.floor(1e9 + Math.random() * 8e9)}@g.us`;

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function shot(page: Page, name: string) {
  const dir = process.env.WA_MENTION_LID_SHOTS;
  if (dir) await page.screenshot({ path: `${dir}/${name}.png` });
}

function message(chatId: string, over: Record<string, unknown> = {}) {
  return {
    type: 'message',
    chatId,
    isGroup: chatId.endsWith('@g.us'),
    fromMe: false,
    senderPhone: chatId.replace(/@.*/, ''),
    senderName: '',
    providerMessageId: `e2e-${uid()}`,
    body: 'hola',
    timestamp: new Date().toISOString(),
    ...over,
  };
}

async function fakeLinesNumber(request: APIRequestContext) {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Lid ${uid()}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const info = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const post = async (list: unknown[]) => {
    const res = await request.post(new URL(info.webhookUrl).pathname, { data: { events: list } });
    expect(res.ok(), await res.text()).toBe(true);
  };
  return { id, post };
}

async function inboxAccount(request: APIRequestContext) {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 10_000 }).toBe('connected');
  const [acc] = await sql("SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = 'demo@zerosoft.ai'");
  return async (list: unknown[]) => {
    const res = await request.post(`/api/inbox/webhook/${acc.id}/${acc.webhook_secret}`, { data: { events: list } });
    expect(res.ok()).toBe(true);
  };
}

/** Un clic afuera del campo y de la lista: en los mensajes, justo arriba de la lista del "@". */
async function clickAbove(page: Page, pop: Locator) {
  const box = (await pop.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, Math.max(box.y - 40, 140));
}

async function noSideScroll(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

/** La lista del "@" con la persona por lid: su nombre, sin número, 40 px de alto y dentro de la pantalla. */
async function checkLidOption(pop: Locator, name: string, digits: string, width: number) {
  const opt = pop.getByTestId('mention-lid');
  await expect(opt).toHaveCount(1);
  await expect(opt).toContainText(name);
  await expect(opt.locator('.wa-mention-phone')).toHaveCount(0);
  await expect(pop).not.toContainText(digits);
  expect((await opt.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  const box = (await pop.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
}

/** Manda el mensaje: en el teléfono Enter hace un renglón nuevo (keyboard.ts enterSends), así que se toca Enviar. */
async function sendKey(page: Page, width: number) {
  if (width < 500) await page.locator('.wa-composer .wa-send').first().tap();
  else await page.keyboard.press('Enter');
}

for (const width of [1280, 390]) {
  test.describe(`a ${width}`, () => {
    test.use({ hasTouch: width < 500 });

    test(`Lines: alguien sin número a la vista se menciona por su nombre (${width})`, async ({ page, request }) => {
      test.setTimeout(420_000);
      const errors = watchErrors(page);
      const n = await fakeLinesNumber(request);
      const tag = uid();
      const one = phone();
      const hidden = lid();
      const gid = groupId();
      const title = `Lid ${tag}`;
      const name = `Lu Lid ${tag}`;
      await n.post([
        {
          type: 'fake_contacts',
          contacts: [
            { phone: one, name: `Persona Uno ${tag}`, groups: [gid] },
            { lid: hidden, name, groups: [gid] },
          ],
        },
      ]);
      await n.post([message(gid, { chatName: title, senderPhone: one, senderName: `Persona Uno ${tag}`, body: 'hola' })]);
      // Los participantes por lid ya están guardados (al leer los miembros del grupo nuevo).
      await expect.poll(async () => (await sql('SELECT l.lid FROM groups_member_lids l JOIN groups_chats c ON c.id = l.chat_id WHERE c.number_id = ?', [n.id])).map((r) => String(r.lid)), { timeout: 30_000 }).toEqual([hidden]);

      const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [n.id, gid]);
      // La ruta de mensajes ya cargada (con `next dev` compila la primera vez, y el envío espera 30 s como mucho).
      expect((await request.get(`/api/groups/chats/${String(chat.id)}/messages?limit=1`, { timeout: 180_000 })).ok()).toBe(true);

      try {
        await page.setViewportSize({ width, height: width > 500 ? 800 : 844 });
        await page.goto(`/en/app/lines/inbox/${String(chat.id)}`, { waitUntil: 'networkidle' });
        await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible({ timeout: 180_000 });
        await expect(page.locator('.wa-head-sub')).toContainText(`Persona Uno ${tag}`, { timeout: 20_000 });

        const input = page.getByRole('textbox', { name: 'WhatsApp' });
        const pop = page.getByRole('listbox', { name: 'Mention someone' });
        // Hasta que la pantalla responde (lo tipeado antes de cargar no abre la lista), con la persona por lid.
        await expect(async () => {
          await input.fill('');
          await input.click();
          await input.pressSequentially('Hola @');
          await expect(pop.getByTestId('mention-lid')).toBeVisible({ timeout: 5_000 });
        }).toPass({ timeout: 90_000 });
        await checkLidOption(pop, name, hidden, width);
        await noSideScroll(page);
        await shot(page, `lines-lid-list-${width}`);

        // Esc la cierra; tocar afuera también.
        await page.keyboard.press('Escape');
        await expect(pop).toBeHidden();
        await page.keyboard.press('Backspace');
        await input.pressSequentially('@');
        await expect(pop).toBeVisible();
        await clickAbove(page, pop);
        await expect(pop).toBeHidden();

        await input.click();
        await page.keyboard.press('End');
        await page.keyboard.press('Backspace');
        await input.pressSequentially('@lu l');
        await expect(pop.getByRole('option').first().getByTestId('mention-lid')).toBeVisible();
        if (width < 500) await pop.getByTestId('mention-lid').tap();
        else await page.keyboard.press('Enter');
        await expect(pop).toBeHidden();
        await expect(input).toHaveValue(`Hola @${name} `);
        await expect(page.locator('.wa-input-mirror .wa-input-mention')).toHaveText(`@${name}`);
        await input.pressSequentially('nos vemos');
        await shot(page, `lines-lid-field-${width}`);

        const sent = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/groups\/chats\/[^/]+\/messages$/.test(r.url()));
        await sendKey(page, width);
        const payload = (await sent).postDataJSON() as { body: string; mentions?: string[] };
        expect(payload.body).toBe(`Hola @${hidden} nos vemos`);
        expect(payload.mentions).toEqual([`${hidden}@lid`]);
        // Salió con el lid en la lista de mencionados (el falso devuelve los JIDs en el id) y así quedó guardada.
        const row = async () =>
          (await sql("SELECT provider_message_id, meta FROM groups_messages WHERE number_id = ? AND direction = 'out' AND body = ?", [n.id, `Hola @${hidden} nos vemos`]))[0] ?? null;
        await expect.poll(async () => String((await row())?.provider_message_id ?? ''), { timeout: 30_000 }).toContain('~');
        const out = (await row())!;
        expect(String(out.provider_message_id).split('~')[1]).toBe(`${hidden}@lid`);
        expect(JSON.parse(String(out.meta)).mentions).toEqual([`${hidden}@lid`]);
        // En la burbuja, "@Nombre" con estilo de mención; nunca los dígitos del lid.
        const bubble = page.locator('.gr-msg', { hasText: 'nos vemos' }).last();
        await expect(bubble.locator('.wa-mention')).toHaveText(`@${name}`, { timeout: 30_000 });
        await expect(bubble).not.toContainText(hidden);
        await noSideScroll(page);
        await shot(page, `lines-lid-sent-${width}`);
        expect(errors, errors.join('\n')).toEqual([]);
      } finally {
        await request.delete(`/api/groups/numbers/${n.id}`).catch(() => null);
      }
    });

    test(`Inbox: alguien sin número a la vista se menciona por su nombre (${width})`, async ({ page, request }) => {
      test.setTimeout(300_000);
      const errors = watchErrors(page);
      const post = await inboxAccount(request);
      const tag = uid();
      const one = phone();
      const hidden = lid();
      const gid = groupId();
      const title = `Grupo lid ${tag}`;
      const name = `Lu Lid ${tag}`;
      await post([
        {
          type: 'fake_contacts',
          contacts: [
            { phone: one, name: `Persona Uno ${tag}`, groups: [gid] },
            { lid: hidden, name, groups: [gid] },
          ],
        },
      ]);
      await post([message(gid, { chatName: title, senderPhone: one, senderName: `Persona Uno ${tag}`, body: 'buenas' })]);

      await page.setViewportSize({ width, height: width > 500 ? 800 : 844 });
      await page.goto('/es/app/inbox', { waitUntil: 'networkidle' });
      await page.locator('.ib-item', { hasText: title }).locator('.ib-row-btn').click({ timeout: 90_000 });
      const input = page.locator('.ib-wa-composer textarea.wa-input');
      await expect(async () => {
        const retry = page.getByRole('button', { name: 'Reintentar' });
        if (await retry.isVisible()) await retry.click();
        await expect(input).toBeVisible({ timeout: 15_000 });
      }).toPass({ timeout: 180_000 });
      // Los datos del grupo (con quienes solo tienen lid) llegan con la info del chat.
      const pop = page.locator('.ib-wa-mentions');
      await expect(async () => {
        await input.fill('');
        await input.click();
        await input.pressSequentially('Reunión @');
        await expect(pop.getByTestId('mention-lid')).toBeVisible({ timeout: 5_000 });
      }).toPass({ timeout: 60_000 });
      await checkLidOption(pop, name, hidden, width);
      await noSideScroll(page);
      await shot(page, `inbox-lid-list-${width}`);

      await page.keyboard.press('Escape');
      await expect(pop).toBeHidden();
      await page.keyboard.press('Backspace');
      await input.pressSequentially('@');
      await expect(pop).toBeVisible();
      await clickAbove(page, pop);
      await expect(pop).toBeHidden();

      await input.click();
      await page.keyboard.press('End');
      await page.keyboard.press('Backspace');
      await input.pressSequentially('@lu l');
      await expect(pop.getByRole('option').first().getByTestId('mention-lid')).toBeVisible();
      if (width < 500) await pop.getByTestId('mention-lid').tap();
      else await page.keyboard.press('Enter');
      await expect(input).toHaveValue(`Reunión @${name} `);
      await expect(page.locator('.wa-input-mirror .wa-input-mention')).toHaveText(`@${name}`);
      await shot(page, `inbox-lid-field-${width}`);

      const sent = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/inbox\/threads\/[^/]+\/messages$/.test(r.url()));
      await sendKey(page, width);
      const payload = (await sent).postDataJSON() as { body: string; mentions?: string[] };
      expect(payload.body).toBe(`Reunión @${hidden}`);
      expect(payload.mentions).toEqual([`${hidden}@lid`]);
      const sentRow = async () =>
        (await sql('SELECT m.external_id FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.external_id = ? AND m.from_me = 1 AND m.body = ?', [gid, `Reunión @${hidden}`]))[0] ?? null;
      await expect.poll(async () => String((await sentRow())?.external_id ?? ''), { timeout: 30_000 }).toContain('~');
      expect(String((await sentRow())!.external_id).split('~')[1]).toBe(`${hidden}@lid`);
      // En la burbuja, el nombre; nunca los dígitos del lid.
      const bubble = page.locator('.gr-msg', { hasText: 'Reunión' }).last();
      await expect(bubble.locator('.wa-mention')).toHaveText(`@${name}`, { timeout: 30_000 });
      await expect(bubble).not.toContainText(hidden);
      await noSideScroll(page);
      await shot(page, `inbox-lid-sent-${width}`);
      expect(errors, errors.join('\n')).toEqual([]);
    });

    test(`Lines: alguien sin número ni nombre conocido también se menciona (${width})`, async ({ page, request }) => {
      test.setTimeout(420_000);
      const errors = watchErrors(page);
      const n = await fakeLinesNumber(request);
      const tag = uid();
      const one = phone();
      const nameless = lid();
      const gid = groupId();
      const title = `Sin nombre ${tag}`;
      await n.post([
        {
          type: 'fake_contacts',
          contacts: [
            { phone: one, name: `Persona Uno ${tag}`, groups: [gid] },
            { lid: nameless, groups: [gid] },
          ],
        },
      ]);
      await n.post([message(gid, { chatName: title, senderPhone: one, senderName: `Persona Uno ${tag}`, body: 'hola' })]);
      await expect.poll(async () => (await sql('SELECT l.lid FROM groups_member_lids l JOIN groups_chats c ON c.id = l.chat_id WHERE c.number_id = ?', [n.id])).map((r) => String(r.lid)), { timeout: 30_000 }).toEqual([nameless]);
      const [chat] = await sql('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', [n.id, gid]);
      expect((await request.get(`/api/groups/chats/${String(chat.id)}/messages?limit=1`, { timeout: 180_000 })).ok()).toBe(true);

      try {
        await page.setViewportSize({ width, height: width > 500 ? 800 : 844 });
        await page.goto(`/en/app/lines/inbox/${String(chat.id)}`, { waitUntil: 'networkidle' });
        await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible({ timeout: 180_000 });
        const input = page.getByRole('textbox', { name: 'WhatsApp' });
        const pop = page.getByRole('listbox', { name: 'Mention someone' });
        await expect(async () => {
          await input.fill('');
          await input.click();
          await input.pressSequentially('Hi @');
          await expect(pop.getByTestId('mention-lid')).toBeVisible({ timeout: 5_000 });
        }).toPass({ timeout: 90_000 });
        const opt = pop.getByTestId('mention-lid');
        await expect(opt).toHaveCount(1);
        // Una etiqueta ("Member 1"), sin número ni los dígitos del lid, y dentro de la pantalla.
        const label = ((await opt.locator('.wa-mention-name').textContent()) ?? '').trim();
        expect(label.length).toBeGreaterThan(0);
        expect(label).not.toContain(nameless);
        await expect(opt.locator('.wa-mention-phone')).toHaveCount(0);
        const box = (await pop.boundingBox())!;
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(width);
        await noSideScroll(page);
        await shot(page, `lines-lid-unnamed-list-${width}`);
        // Hover estable: pasar por encima no la cierra ni la mueve (medida con la animación de entrada terminada).
        if (width > 500) {
          const settled = () => pop.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)).then(() => el.getBoundingClientRect().y));
          const before = await settled();
          await opt.hover();
          await expect(pop).toBeVisible();
          expect(Math.abs((await settled()) - before)).toBeLessThan(1);
        }
        // Esc la cierra; tocar afuera también.
        await page.keyboard.press('Escape');
        await expect(pop).toBeHidden();
        await page.keyboard.press('Backspace');
        await input.pressSequentially('@');
        await expect(pop).toBeVisible();
        await clickAbove(page, pop);
        await expect(pop).toBeHidden();

        await input.click();
        await page.keyboard.press('End');
        await page.keyboard.press('Backspace');
        await input.pressSequentially('@');
        if (width < 500) await pop.getByTestId('mention-lid').tap();
        else await pop.getByTestId('mention-lid').click();
        await expect(pop).toBeHidden();
        await expect(input).toHaveValue(`Hi @${label} `);
        await expect(page.locator('.wa-input-mirror .wa-input-mention')).toHaveText(`@${label}`);
        await input.pressSequentially('welcome');

        const sent = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/groups\/chats\/[^/]+\/messages$/.test(r.url()));
        await sendKey(page, width);
        const payload = (await sent).postDataJSON() as { body: string; mentions?: string[] };
        expect(payload.body).toBe(`Hi @${nameless} welcome`);
        expect(payload.mentions).toEqual([`${nameless}@lid`]);
        const row = async () =>
          (await sql("SELECT provider_message_id, meta FROM groups_messages WHERE number_id = ? AND direction = 'out' AND body = ?", [n.id, `Hi @${nameless} welcome`]))[0] ?? null;
        await expect.poll(async () => String((await row())?.provider_message_id ?? ''), { timeout: 30_000 }).toContain('~');
        expect(String((await row())!.provider_message_id).split('~')[1]).toBe(`${nameless}@lid`);
        // La burbuja lo nombra igual que la lista; nunca los dígitos.
        const bubble = page.locator('.gr-msg', { hasText: 'welcome' }).last();
        await expect(bubble.locator('.wa-mention')).toHaveText(`@${label}`, { timeout: 30_000 });
        await expect(bubble).not.toContainText(nameless);
        await noSideScroll(page);
        await shot(page, `lines-lid-unnamed-sent-${width}`);
        expect(errors, errors.join('\n')).toEqual([]);
      } finally {
        await request.delete(`/api/groups/numbers/${n.id}`).catch(() => null);
      }
    });

    test(`Inbox: alguien sin número ni nombre conocido también se menciona (${width})`, async ({ page, request }) => {
      test.setTimeout(300_000);
      const errors = watchErrors(page);
      const post = await inboxAccount(request);
      const tag = uid();
      const one = phone();
      const nameless = lid();
      const gid = groupId();
      const title = `Grupo sin nombre ${tag}`;
      await post([
        {
          type: 'fake_contacts',
          contacts: [
            { phone: one, name: `Persona Uno ${tag}`, groups: [gid] },
            { lid: nameless, groups: [gid] },
          ],
        },
      ]);
      await post([message(gid, { chatName: title, senderPhone: one, senderName: `Persona Uno ${tag}`, body: 'buenas' })]);

      await page.setViewportSize({ width, height: width > 500 ? 800 : 844 });
      await page.goto('/es/app/inbox', { waitUntil: 'networkidle' });
      await page.locator('.ib-item', { hasText: title }).locator('.ib-row-btn').click({ timeout: 90_000 });
      const input = page.locator('.ib-wa-composer textarea.wa-input');
      await expect(async () => {
        const retry = page.getByRole('button', { name: 'Reintentar' });
        if (await retry.isVisible()) await retry.click();
        await expect(input).toBeVisible({ timeout: 15_000 });
      }).toPass({ timeout: 180_000 });
      const pop = page.locator('.ib-wa-mentions');
      await expect(async () => {
        await input.fill('');
        await input.click();
        await input.pressSequentially('Hola @');
        await expect(pop.getByTestId('mention-lid')).toBeVisible({ timeout: 5_000 });
      }).toPass({ timeout: 60_000 });
      const opt = pop.getByTestId('mention-lid');
      await expect(opt).toHaveCount(1);
      const label = ((await opt.locator('.wa-mention-name').textContent()) ?? '').trim();
      expect(label.length).toBeGreaterThan(0);
      expect(label).not.toContain(nameless);
      await expect(opt.locator('.wa-mention-phone')).toHaveCount(0);
      const box = (await pop.boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      await noSideScroll(page);
      await shot(page, `inbox-lid-unnamed-list-${width}`);

      await page.keyboard.press('Escape');
      await expect(pop).toBeHidden();
      await page.keyboard.press('Backspace');
      await input.pressSequentially('@');
      await expect(pop).toBeVisible();
      await clickAbove(page, pop);
      await expect(pop).toBeHidden();

      await input.click();
      await page.keyboard.press('End');
      await page.keyboard.press('Backspace');
      await input.pressSequentially('@');
      if (width < 500) await pop.getByTestId('mention-lid').tap();
      else await pop.getByTestId('mention-lid').click();
      await expect(input).toHaveValue(`Hola @${label} `);

      const sent = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/inbox\/threads\/[^/]+\/messages$/.test(r.url()));
      await sendKey(page, width);
      const payload = (await sent).postDataJSON() as { body: string; mentions?: string[] };
      expect(payload.body).toBe(`Hola @${nameless}`);
      expect(payload.mentions).toEqual([`${nameless}@lid`]);
      const bubble = page.locator('.gr-msg', { hasText: 'Hola' }).last();
      await expect(bubble.locator('.wa-mention')).toHaveText(`@${label}`, { timeout: 30_000 });
      await expect(bubble).not.toContainText(nameless);
      await noSideScroll(page);
      await shot(page, `inbox-lid-unnamed-sent-${width}`);
      expect(errors, errors.join('\n')).toEqual([]);
    });
  });
}
