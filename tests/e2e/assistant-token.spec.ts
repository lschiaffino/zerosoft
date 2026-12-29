import { e2eDb } from './helpers/db';
import { switchLook } from './helpers/look';
import { ownWorkspace } from './helpers/own-workspace';
import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

/**
 * Token de API desde el asistente (modelo falso, ASSISTANT_FAKE=1): el asistente propone una tarjeta, la persona
 * revisa nombre, acceso y vencimiento y aprieta "Create token"; el valor se muestra una vez con Copiar y no queda en
 * la charla. El token sirve para leer Inbox y nada más, aparece en Ajustes › API con su vencimiento y se revoca ahí.
 * Cancelar no crea nada. La tarjeta entra en 390px en los cinco aspectos, en claro y en oscuro.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'];

async function sql(statement: string, args: Array<string | number | null> = []) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: statement, args })).rows as unknown as Array<Record<string, unknown>>;
  } finally {
    db.close();
  }
}

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

async function ask(page: Page, text: string) {
  const input = page.getByRole('textbox', { name: /Ask anything/ });
  await expect(page.locator('.asst-messages')).toHaveAttribute('aria-busy', 'false', { timeout: 30_000 });
  await input.fill(text);
  await input.press('Enter');
}

/** La tarjeta de token del último pedido, esperando el clic. */
async function tokenCard(page: Page): Promise<Locator> {
  const card = page.getByTestId('assistant-msg-assistant').last().locator('[data-testid="assistant-action"][data-kind="token"]');
  await expect(card).toHaveAttribute('data-status', 'pending', { timeout: 60_000 });
  return card;
}

const keyNames = async (request: APIRequestContext) => ((await (await request.get('/api/keys')).json()) as { keys: Array<{ name: string }> }).keys.map((k) => k.name);
const bearer = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });
const noSideScroll = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

test.describe('own workspace: crear', () => {
  ownWorkspace('assistant-token');

  test('pedir un token de Inbox: tarjeta, crear, copiar una vez, sirve solo para leer Inbox, Ajustes y revocar', async ({ page, request, context }) => {
    const errors = watchErrors(page);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize({ width: 1280, height: 800 });
    const name = `Muse ${uid()}`;
    await page.goto('/en/app/assistant', { waitUntil: 'networkidle' });
    await ask(page, `Give me an Inbox token for my agent ${name}`);

    // La tarjeta dice qué se va a crear: nombre, solo lectura de Inbox, 90 días. Todavía no hay ninguna key.
    const card = await tokenCard(page);
    await expect(card.getByTestId('assistant-token-name')).toHaveValue(name);
    await expect(card.getByRole('checkbox', { name: 'Inbox' })).toBeChecked();
    await expect(card.getByTestId('assistant-token-write')).not.toBeChecked();
    await expect(card.getByTestId('assistant-token-scopes')).toHaveText('inbox:read');
    await expect(card.getByTestId('assistant-token-expiry')).toHaveValue('90');
    await expect(card.getByTestId('assistant-token-warn')).toHaveCount(0);
    expect(await keyNames(request)).not.toContain(name);
    // El asistente no se niega ni manda a Ajustes: avisa que la tarjeta está lista.
    await expect(page.getByTestId('assistant-msg-assistant').last()).toContainText('press Create token');

    // Sin ninguna app elegida no se puede crear.
    await card.getByRole('checkbox', { name: 'Inbox' }).uncheck();
    await expect(card.getByTestId('assistant-token-create')).toBeDisabled();
    await card.getByRole('checkbox', { name: 'Inbox' }).check();

    // Crear: el valor aparece una vez, con Copiar.
    await card.getByTestId('assistant-token-create').click();
    await expect(card).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
    const secret = card.getByTestId('assistant-token-secret');
    await expect(secret).toHaveText(/^zs_[A-Za-z0-9_-]{32}$/);
    const token = (await secret.textContent())!;
    await expect(card).toContainText("you won't see it again");
    await card.getByTestId('assistant-token-copy').click();
    await expect(card.getByTestId('assistant-token-copy')).toHaveText('Copied');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(token);
    await expect(card.getByTestId('assistant-token-result')).toContainText(`Token "${name}" created (${token.slice(0, 10)}…). Inbox: read only.`);

    // Sirve para leer Inbox; no para escribir en Inbox ni para otra app.
    expect((await request.get('/api/v1/inbox/threads', bearer(token))).status()).toBe(200);
    const write = await request.post('/api/v1/inbox/threads/none/actions', { ...bearer(token), data: { action: 'done' } });
    expect(write.status()).toBe(403);
    expect(((await write.json()) as { error: { code: string } }).error.code).toBe('insufficient_scope');
    const crm = await request.get('/api/v1/crm/contacts', bearer(token));
    expect(crm.status()).toBe(403);
    expect(((await crm.json()) as { error: { code: string } }).error.code).toBe('insufficient_scope');

    // El valor no quedó en la charla, ni en la acción, ni en el registro del asistente.
    for (const [table, cols] of [
      ['assistant_messages', ['content', 'parts']],
      ['assistant_actions', ['input', 'result', 'summary', 'details']],
      ['assistant_audit', ['input', 'outcome']],
    ] as const) {
      const where = cols.map((c) => `${c} LIKE ?`).join(' OR ');
      const rows = await sql(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`, cols.map(() => `%${token}%`));
      expect(Number(rows[0].n), table).toBe(0);
    }

    // "Ya lo guardé" lo saca de la pantalla; al volver a abrir la charla tampoco está.
    await card.getByTestId('assistant-token-saved').click();
    await expect(card.getByTestId('assistant-token-secret')).toHaveCount(0);
    await page.reload({ waitUntil: 'networkidle' });
    const again = page.locator('[data-testid="assistant-action"][data-kind="token"]').last();
    await expect(again).toHaveAttribute('data-status', 'done');
    await expect(again.getByTestId('assistant-token-result')).toContainText(`Token "${name}" created`);
    await expect(again.getByTestId('assistant-token-secret')).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText(token);

    // En Ajustes › API: está en la lista con su vencimiento, y se revoca.
    await again.getByTestId('assistant-token-manage').click();
    await expect(page).toHaveURL(/\/en\/app\/settings\/api/);
    const row = page.getByRole('row').filter({ hasText: name });
    await expect(row).toBeVisible();
    await expect(row.getByTestId('api-key-expiry')).toContainText('Expires');
    await expect(row).toContainText('inbox:read');
    page.once('dialog', (d) => void d.accept());
    await row.getByRole('button', { name: `Revoke ${name}` }).click();
    await expect(page.getByRole('row').filter({ hasText: name })).toHaveCount(0);
    expect((await request.get('/api/v1/inbox/threads', bearer(token))).status()).toBe(401);
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

test.describe('own workspace: cancelar y permitir cambios', () => {
  ownWorkspace('assistant-token-b');

  test('cancelar no crea nada; con "Allow changes" el token también escribe en Inbox', async ({ page, request }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    const cancelled = `Scout ${uid()}`;
    await page.goto('/en/app/assistant', { waitUntil: 'networkidle' });
    await ask(page, `Give me an Inbox token for my agent ${cancelled}`);
    let card = await tokenCard(page);
    await card.getByTestId('assistant-token-cancel').click();
    await expect(card).toHaveAttribute('data-status', 'cancelled');
    await expect(card.getByTestId('assistant-token-result')).toContainText('No token was created');
    await expect(card.getByTestId('assistant-token-secret')).toHaveCount(0);
    expect(await keyNames(request)).not.toContain(cancelled);

    // Otra tarjeta: nombre editado, cambios permitidos y 7 días.
    await ask(page, 'Give me an Inbox token for my agent Draft');
    card = await tokenCard(page);
    const name = `Writer ${uid()}`;
    await card.getByTestId('assistant-token-name').fill(name);
    await card.getByTestId('assistant-token-write').check();
    await expect(card.getByTestId('assistant-token-scopes')).toHaveText('inbox:read inbox:write');
    await card.getByTestId('assistant-token-expiry').selectOption('7');
    // Enter en el nombre confirma, como el botón.
    await card.getByTestId('assistant-token-name').press('Enter');
    await expect(card).toHaveAttribute('data-status', 'done', { timeout: 30_000 });
    const token = (await card.getByTestId('assistant-token-secret').textContent())!;
    await expect(card.getByTestId('assistant-token-result')).toContainText(`Token "${name}" created`);
    await expect(card.getByTestId('assistant-token-result')).toContainText('read and write');
    expect(await keyNames(request)).toContain(name);
    // Ya no lo frena el scope de escritura (el hilo no existe: responde otra cosa que 401 o 403).
    const write = await request.post('/api/v1/inbox/threads/none/actions', { ...bearer(token), data: { action: 'done' } });
    expect([401, 403]).not.toContain(write.status());
    // Sigue sin llegar a otra app.
    expect((await request.get('/api/v1/crm/contacts', bearer(token))).status()).toBe(403);
    // La confirmación de siempre no crea tokens: la tarjeta ya usada responde 409 y la general, 403 o 409.
    const stale = await request.post(`/api/assistant/actions/${await actionId(name)}`, { data: { decision: 'confirm', locale: 'en' } });
    expect([403, 409]).toContain(stale.status());
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

/** Id de la acción cuyo resultado nombra ese token. */
async function actionId(name: string): Promise<string> {
  const rows = await sql(`SELECT id FROM assistant_actions WHERE tool = 'propose_api_token' AND result LIKE ? ORDER BY created_at DESC LIMIT 1`, [`%${name}%`]);
  return String(rows[0].id);
}

test.describe('own workspace: aspectos', () => {
  ownWorkspace('assistant-token-c');

  test('390px en los cinco aspectos, en claro y en oscuro: sin scroll lateral y con objetivos de 40px', async ({ page, request }) => {
    test.slow();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/en/app/assistant', { waitUntil: 'networkidle' });
    await ask(page, `Give me an Inbox and crm token for my agent ${'Muse'.repeat(6)} ${uid()}`);
    await tokenCard(page);
    await expect(page).toHaveURL(/[?&]c=/);
    const url = page.url();
    try {
      for (const look of LOOKS) {
        for (const scheme of ['light', 'dark'] as const) {
          await page.emulateMedia({ colorScheme: scheme });
          await switchLook(page, look, request);
          await page.goto(url, { waitUntil: 'networkidle' });
          const card = page.locator('[data-testid="assistant-action"][data-kind="token"]').last();
          await expect(card).toHaveAttribute('data-status', 'pending');
          await card.getByTestId('assistant-token-create').scrollIntoViewIfNeeded();
          expect(await noSideScroll(page), `${look} ${scheme}`).toBeLessThanOrEqual(1);
          for (const id of ['assistant-token-create', 'assistant-token-cancel', 'assistant-token-name', 'assistant-token-expiry']) {
            const box = (await card.getByTestId(id).boundingBox())!;
            expect(box.height, `${look} ${scheme} ${id}`).toBeGreaterThanOrEqual(40);
            expect(box.x + box.width, `${look} ${scheme} ${id}`).toBeLessThanOrEqual(391);
          }
          // La casilla se toca por su renglón entero.
          const check = (await card.locator('.asst-token-check').first().boundingBox())!;
          expect(check.height, `${look} ${scheme} check`).toBeGreaterThanOrEqual(40);
        }
      }
    } finally {
      await switchLook(page, 'current', request);
    }
  });
});
