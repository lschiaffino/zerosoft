import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Track ← Chat: dos conversaciones de Chat vinculadas a un issue (una resuelta). Desde la sección de pedidos de
 * clientes del issue, "Responder en N chats" abre el formulario con un texto prellenado; Esc lo cierra y devuelve el
 * foco; enviar deja una respuesta del equipo en cada conversación y reabre la resuelta. Con el issue terminado el
 * botón se destaca. Accesos: otro workspace recibe 404. El bloque en los cinco aspectos, claro y oscuro, a 1280 y
 * 390, sin scroll lateral. Selectores por testid, rol y data-*.
 */
test.setTimeout(240_000);

const uid = () => Math.random().toString(36).slice(2, 8);
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

/** Widget, dos visitantes con su conversación y un issue de Track vinculado a las dos. */
async function setup(request: APIRequestContext) {
  const widget = await ok<{ id: string }>(request.post('/api/chat/widgets', { data: { name: `Reply ${uid()}` } }));
  // Conversaciones directo en la base: /api/chat/messages tiene un tope por IP que comparten todos los specs.
  const db = e2eDb();
  const rows: Array<{ id: string }> = [];
  try {
    for (const n of [1, 2]) {
      const visitor = `vis_${uid()}${uid()}`;
      const id = crypto.randomUUID();
      await db.execute({ sql: 'INSERT INTO chat_visitors (id, widget_id, external_id, name) VALUES (?, ?, ?, ?)', args: [visitor, widget.id, visitor, `Visitor ${uid()}`] });
      await db.execute({ sql: 'INSERT INTO chat_conversations (id, widget_id, visitor_id) VALUES (?, ?, ?)', args: [id, widget.id, visitor] });
      await db.execute({
        sql: "INSERT INTO chat_messages (id, conversation_id, sender_type, body, created_at) VALUES (?, ?, 'visitor', ?, ?)",
        args: [crypto.randomUUID(), id, `Need PDF export ${n}`, new Date().toISOString()],
      });
      rows.push({ id });
    }
  } finally {
    db.close();
  }
  const project = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Support ${uid()}` } }));
  const { issue } = await ok<{ issue: { issueId: string; identifier: string } }>(
    request.post(`/api/chat/conversations/${rows[0].id}/track`, { data: { projectId: project.id, title: `Export to PDF ${uid()}` } }),
  );
  await ok(request.post(`/api/chat/conversations/${rows[1].id}/track`, { data: { identifier: issue.identifier } }));
  await ok(request.patch(`/api/chat/conversations/${rows[1].id}`, { data: { status: 'resolved' } }));
  return { projectId: project.id, issueId: issue.issueId, conversations: rows.map((r) => r.id) };
}

async function sideScroll(page: Page) {
  return page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
}

test('responder en todos los chats vinculados desde el issue', async ({ page }) => {
  await page.goto('/en/app/track', { waitUntil: 'domcontentloaded' });
  const s = await setup(page.request);
  await page.goto(`/en/app/track/issues/${s.issueId}`, { waitUntil: 'networkidle' });

  const block = page.getByTestId('track-chat-reply');
  // La sección espera a /insights del issue (bajo next dev, la primera vez compila la ruta).
  await expect(block).toBeVisible({ timeout: 90_000 });
  await expect(block).not.toHaveAttribute('data-done', 'true');
  // Dos visitantes sin email cuentan como dos clientes.
  await expect(page.getByTestId('track-requests-count')).toHaveText('2');

  // Abrir con texto prellenado; Esc cierra y el foco vuelve al botón.
  const openBtn = page.getByTestId('track-chat-reply-open');
  await openBtn.click();
  const body = page.getByTestId('track-chat-reply-body');
  await expect(body).toBeFocused();
  await expect(body).not.toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('track-chat-reply-form')).toHaveCount(0);
  await expect(openBtn).toBeFocused();

  // Enviar: una respuesta del equipo en cada conversación; la resuelta se reabre.
  await openBtn.click();
  const text = `Shipped ${uid()}`;
  await body.fill(text);
  await page.getByTestId('track-chat-reply-send').click();
  await expect(page.getByTestId('track-chat-reply-result')).toBeVisible();
  await expect(page.getByTestId('track-chat-reply-form')).toHaveCount(0);
  for (const id of s.conversations) {
    const { messages } = await ok<{ messages: Array<{ sender_type: string; body: string; is_note: number }> }>(page.request.get(`/api/chat/conversations/${id}/messages`));
    expect(messages.filter((m) => m.sender_type === 'user' && m.body === text && !m.is_note)).toHaveLength(1);
  }
  const reopened = await ok<{ status: string }>(page.request.get(`/api/chat/conversations/${s.conversations[1]}`));
  expect(reopened.status).toBe('open');

  // Validación del servidor.
  expect((await page.request.post(`/api/track/issues/${s.issueId}/customer-requests/reply`, { data: { body: '  ' } })).status()).toBe(400);

  // Con el issue terminado, el botón se destaca.
  const { rows: statuses } = await ok<{ rows: Array<{ id: string; category: string }> }>(page.request.get(`/api/track/projects/${s.projectId}/statuses`));
  await ok(page.request.patch(`/api/track/issues/${s.issueId}`, { data: { statusId: statuses.find((x) => x.category === 'done')!.id } }));
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByTestId('track-chat-reply')).toHaveAttribute('data-done', 'true');
});

test('otro workspace no puede responder en los chats de un issue ajeno', async ({ page, browser, baseURL }) => {
  await page.goto('/en/app/track', { waitUntil: 'domcontentloaded' });
  const s = await setup(page.request);
  const ctx = await browser.newContext({ baseURL });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: `reply-out-${uid()}@darwin-e2e.io`, url: baseURL! }]);
  const other = await ctx.newPage();
  try {
    await ok(other.request.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Reply out', locale: 'en' } }));
    expect((await other.request.post(`/api/track/issues/${s.issueId}/customer-requests/reply`, { data: { body: 'hi' } })).status()).toBe(404);
  } finally {
    await ctx.close();
  }
});

test('bloque de respuesta en los cinco aspectos, claro y oscuro, 1280 y 390', async ({ page, baseURL }) => {
  await page.goto('/en/app/track', { waitUntil: 'domcontentloaded' });
  const s = await setup(page.request);
  const { rows: statuses } = await ok<{ rows: Array<{ id: string; category: string }> }>(page.request.get(`/api/track/projects/${s.projectId}/statuses`));
  await ok(page.request.patch(`/api/track/issues/${s.issueId}`, { data: { statusId: statuses.find((x) => x.category === 'done')!.id } }));
  const shots = process.env.E2E_SHOTS_DIR;
  try {
    for (const look of LOOKS) {
      await ok(page.request.put('/api/profile/look', { data: { look } }));
      for (const theme of ['light', 'dark'] as const) {
        await page.context().addCookies([{ name: 'zs_theme', value: theme, url: baseURL! }]);
        await page.setViewportSize({ width: 1280, height: 860 });
        await page.goto(`/en/app/track/issues/${s.issueId}`, { waitUntil: 'networkidle' });
        await expect(page.locator('html'), `${look} ${theme}`).toHaveAttribute('data-look', look);
        // El tamaño cambia sin recargar (menos compilaciones bajo next dev).
        for (const size of [{ width: 1280, height: 860 }, { width: 390, height: 844 }]) {
          const where = `${look} ${theme} ${size.width}`;
          await page.setViewportSize(size);
          const section = page.getByTestId('track-requests');
          await expect(page.getByTestId('track-chat-reply'), where).toBeVisible();
          await page.getByTestId('track-chat-reply-open').click();
          await expect(page.getByTestId('track-chat-reply-form'), where).toBeVisible();
          await section.scrollIntoViewIfNeeded();
          expect(await sideScroll(page), `${where}: scroll lateral`).toBeLessThanOrEqual(1);
          // Los botones del formulario quedan dentro de la sección.
          const [box, send] = await Promise.all([section.boundingBox(), page.getByTestId('track-chat-reply-send').boundingBox()]);
          expect(send!.x + send!.width, `${where}: el botón se sale`).toBeLessThanOrEqual(box!.x + box!.width + 1);
          if (shots) await section.screenshot({ path: `${shots}/${look}-${theme}-${size.width}-form.png` });
          await page.keyboard.press('Escape');
          if (shots) await section.screenshot({ path: `${shots}/${look}-${theme}-${size.width}.png` });
        }
      }
    }
  } finally {
    await page.request.put('/api/profile/look', { data: { look: 'current' } });
    await page.context().addCookies([{ name: 'zs_theme', value: 'light', url: baseURL! }]);
  }
});
