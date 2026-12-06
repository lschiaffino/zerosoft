import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { e2eDb } from './helpers/db';
import { ownWorkspace } from './helpers/own-workspace';
import { waLinkIp } from './helpers/wa-link';
import { ensureDetailsTab } from './helpers/details-tab';

/**
 * La pestaña AI del panel de un chat, en Lines y en Inbox, a 1280 y 390 (modelo falso de e2e): elegir el rango
 * (desde la última lectura o días), resumir, ver preguntas, compromisos, respuestas sugeridas y ánimo; Insertar pone
 * la respuesta en el campo con Deshacer y no manda nada. Con la IA apagada (cookie del modelo falso) lo dice y no
 * ofrece resumir. Los seguimientos propuestos se crean solo con "Crear" (ticket o tarea en Lines, tarea del CRM en
 * Inbox) y "Descartar" no crea nada; preguntar responde con lo que se ve. Sin desplazamiento lateral; a 390, lo que se
 * toca mide 40px o más.
 * Con L2_SHOTS=<carpeta> guarda capturas en los cinco aspectos, claro y oscuro. Cuenta propia; textos inventados.
 */

test.describe.configure({ timeout: 300_000 });

const email = ownWorkspace('wa-ai-tab');
const uid = () => Math.random().toString(36).slice(2, 8);
const phone = () => `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'];

function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 500) errors.push(`${res.status()} ${new URL(res.url()).pathname}`);
  });
  return errors;
}

const noSideScroll = (page: Page) => page.evaluate(() => document.scrollingElement!.scrollWidth - window.innerWidth);

const events = (from: string, tag: string) =>
  ['Hola, quería consultar por el pedido', '¿Me pasan el precio del plan anual?', 'Mañana les confirmo la dirección'].map((body, i) => ({
    type: 'message',
    chatId: `${from}@s.whatsapp.net`,
    isGroup: false,
    fromMe: false,
    senderPhone: from,
    senderName: `Paula ${tag}`,
    providerMessageId: `ai-${tag}-${i}`,
    body,
    timestamp: new Date(Date.now() - (5 - i) * 60_000).toISOString(),
  }));

async function linesChat(request: APIRequestContext, tag: string): Promise<string> {
  const created = await request.post('/api/groups/numbers', { data: { provider: 'fake', name: `IA ${tag}` } });
  expect(created.ok()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };
  const from = phone();
  const res = await request.post(new URL(webhookUrl).pathname, { data: { events: events(from, tag) } });
  expect(res.ok(), await res.text()).toBe(true);
  const db = e2eDb();
  try {
    return String((await db.execute({ sql: 'SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?', args: [id, `${from}@s.whatsapp.net`] })).rows[0].id);
  } finally {
    db.close();
  }
}

async function inboxChat(request: APIRequestContext, tag: string): Promise<string> {
  await request.post('/api/inbox/whatsapp', waLinkIp());
  await expect.poll(async () => ((await (await request.get('/api/inbox/whatsapp')).json()) as { state: { status: string } }).state.status, { timeout: 30_000 }).toBe('connected');
  const db = e2eDb();
  try {
    const [acc] = (await db.execute({ sql: "SELECT a.id, a.webhook_secret FROM inbox_accounts a JOIN users u ON u.id = a.owner_id WHERE a.kind = 'whatsapp' AND u.email = ?", args: [email] })).rows;
    const from = phone();
    const res = await request.post(`/api/inbox/webhook/${String(acc.id)}/${String(acc.webhook_secret)}`, { data: { events: events(from, tag) } });
    expect(res.ok(), await res.text()).toBe(true);
    return String((await db.execute({ sql: 'SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?', args: [String(acc.id), `${from}@s.whatsapp.net`] })).rows[0].id);
  } finally {
    db.close();
  }
}

/** Los títulos de lo que se creó desde la pestaña en esta prueba: tickets y tareas del chat (Lines) o tareas del CRM (Inbox). */
async function created(app: 'lines' | 'inbox', id: string, tag: string): Promise<string[]> {
  const db = e2eDb();
  try {
    const sql =
      app === 'lines'
        ? `SELECT title FROM groups_tickets WHERE chat_id = ? UNION ALL SELECT a.subject AS title FROM groups_tasks t JOIN crm_activities a ON a.id = t.activity_id WHERE t.chat_id = ?`
        : `SELECT subject AS title FROM crm_activities WHERE type = 'task' AND subject LIKE ?`;
    const args = app === 'lines' ? [id, id] : [`% ${tag}`];
    return (await db.execute({ sql, args })).rows.map((r) => String(r.title));
  } finally {
    db.close();
  }
}

const apps = {
  lines: { url: (id: string) => `/en/app/lines/inbox/${id}`, panel: '.gr-details', head: '.gr-thread-head .wa-head-avatar', cookie: 'groups_ai_fake' },
  inbox: { url: (id: string) => `/en/app/inbox?t=${id}`, panel: '.ib-wa-details', head: '.ib-wa-thread .wa-head-who', cookie: 'inbox_ai_fake' },
} as const;

async function openAiTab(page: Page, app: keyof typeof apps, id: string): Promise<Locator> {
  await page.goto(apps[app].url(id), { waitUntil: 'networkidle' });
  await expect(page.locator('.gr-msg').first()).toBeVisible({ timeout: 45_000 });
  await ensureDetailsTab(page, 'ai', () => page.locator(apps[app].head).first().click());
  return page.locator(apps[app].panel).getByTestId('details-ai');
}

async function shots(page: Page, name: string) {
  const dir = process.env.L2_SHOTS;
  if (!dir) return;
  for (const look of LOOKS) {
    for (const theme of ['light', 'dark']) {
      await page.evaluate(([l, t]) => {
        document.documentElement.setAttribute('data-look', l);
        document.documentElement.setAttribute('data-theme', t);
      }, [look, theme]);
      await page.mouse.move(0, 0);
      await page.screenshot({ path: `${dir}/${name}-${look}-${theme}.png` });
    }
  }
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-look', 'current');
    document.documentElement.setAttribute('data-theme', 'light');
  });
}

for (const app of ['lines', 'inbox'] as const) {
  for (const width of [1280, 390]) {
    test(`${app}: pestaña AI, resumir e insertar una respuesta sin mandarla (${width})`, async ({ page, request }) => {
      const errors = watchErrors(page);
      await page.setViewportSize({ width, height: 844 });
      const tag = uid();
      const id = app === 'lines' ? await linesChat(request, tag) : await inboxChat(request, tag);
      const tab = await openAiTab(page, app, id);
      // Rango: al abrir había mensajes sin leer, así que arranca "desde la última lectura".
      const range = tab.getByTestId('details-ai-range');
      await expect(range.locator('[data-range="unread"]')).toHaveAttribute('aria-pressed', 'true');
      await expect(range.locator('[data-range="unread"]')).toContainText('3');
      // Teclado: con el foco en un rango, Enter lo elige.
      await range.locator('[data-range="7"]').focus();
      await page.keyboard.press('Enter');
      await expect(range.locator('[data-range="7"]')).toHaveAttribute('aria-pressed', 'true');
      await tab.getByTestId('details-ai-run').click();
      const results = tab.getByTestId('details-ai-results');
      await expect(results).toBeVisible();
      await expect(tab.getByTestId('details-ai-summary')).toContainText('3 messages');
      await expect(tab.getByTestId('details-ai-questions')).toContainText('precio del plan anual');
      await expect(tab.getByTestId('details-ai-commitments')).toContainText('Mañana les confirmo');
      await expect(tab.getByTestId('details-ai-mood').locator('[data-mood]')).toHaveAttribute('data-mood', 'neutral');
      await expect(tab.getByTestId('details-ai-results')).toHaveAttribute('data-range', '7');
      expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
      if (width === 390) {
        for (const b of [...(await range.getByRole('button').all()), ...(await tab.getByTestId('details-ai-insert').all()), tab.getByTestId('details-ai-run')]) {
          expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(40);
        }
      }
      if (width === 1280) await shots(page, `${app}-ai-tab-${width}`);

      // Insertar: la respuesta va al campo (si el panel tapa la conversación, se cierra), con Deshacer, y no sale nada.
      const reply = (await tab.getByTestId('details-ai-reply').first().locator('p').textContent())!.trim();
      await tab.getByTestId('details-ai-insert').first().click();
      const field = page.getByTestId('composer-input');
      await expect(field).toHaveValue(reply);
      await expect(field).toBeVisible();
      await expect(page.getByTestId('ai-compose-undo')).toBeVisible();
      if (process.env.L2_SHOTS) await page.screenshot({ path: `${process.env.L2_SHOTS}/${app}-ai-inserted-${width}.png` });
      // El clic falla si algo lo tapa (el panel, cuando se apoya sobre la conversación, se cerró al insertar).
      await page.getByTestId('ai-compose-undo').getByRole('button', { name: 'Undo' }).click({ timeout: 10_000 });
      await expect(field).toHaveValue('');
      // Lines, con una nota interna a medio escribir: no se pisa ni pasa al campo de WhatsApp; el panel avisa.
      if (app === 'lines' && width === 1280) {
        await page.locator('.wa-mode-note').click();
        await field.fill(`Nota a medio escribir ${tag}`);
        // A 1280 el panel tapa la conversación y se cerró al insertar: se vuelve a abrir en la pestaña IA.
        await ensureDetailsTab(page, 'ai', () => page.locator(apps.lines.head).first().click());
        await tab.getByTestId('details-ai-insert').first().click();
        await expect(tab.getByTestId('details-ai-insert-failed')).toBeVisible();
        await expect(field).toHaveValue(`Nota a medio escribir ${tag}`);
        await expect(page.locator('.wa-mode-note')).toHaveAttribute('aria-selected', 'true');
        await field.fill('');
      }
      // Nada salió a WhatsApp: el chat no tiene mensajes propios.
      if (app === 'lines') {
        const r = (await (await request.get(`/api/groups/chats/${id}/messages?limit=60`)).json()) as { messages: Array<{ direction: string }> };
        expect(r.messages.filter((m) => m.direction === 'out')).toEqual([]);
      } else {
        const r = (await (await request.get(`/api/inbox/threads/${id}`)).json()) as { messages: Array<{ fromMe: boolean }> };
        expect(r.messages.filter((m) => m.fromMe)).toEqual([]);
      }
      expect(errors).toEqual([]);
    });
  }

  for (const width of [1280, 390]) {
    test(`${app}: preguntar sobre el chat y crear un seguimiento solo al aprobarlo (${width})`, async ({ page, request }) => {
      const errors = watchErrors(page);
      await page.setViewportSize({ width, height: 844 });
      const tag = uid();
      const id = app === 'lines' ? await linesChat(request, tag) : await inboxChat(request, tag);
      const tab = await openAiTab(page, app, id);
      await tab.getByTestId('details-ai-range').locator('[data-range="7"]').click();
      await tab.getByTestId('details-ai-run').click();
      const proposals = tab.getByTestId('details-ai-proposals');
      const rows = proposals.getByTestId('details-ai-proposal');
      // Dos propuestas: lo que pidió el contacto y lo que quedó prometido.
      await expect(rows).toHaveCount(2);
      const first = rows.nth(0);
      const second = rows.nth(1);
      await expect(first.getByTestId('details-ai-proposal-title')).toHaveValue(/precio del plan anual/);
      await expect(second.getByTestId('details-ai-proposal-title')).toHaveValue(/Mañana les confirmo/);
      // En Lines se elige tarea, ticket o issue (el pedido viene como ticket, sin notas); en Inbox, tarea del CRM o issue.
      if (app === 'lines') {
        await expect(first.getByTestId('details-ai-proposal-kind')).toHaveValue('ticket');
        await expect(first.getByTestId('details-ai-proposal-notes')).toHaveCount(0);
        await expect(second.getByTestId('details-ai-proposal-kind')).toHaveValue('task');
      } else {
        await expect(first.getByTestId('details-ai-proposal-kind')).toHaveValue('task');
        await expect(first.getByTestId('details-ai-proposal-notes')).toHaveValue(/precio del plan anual/);
      }
      await expect(first.getByTestId('details-ai-proposal-kind').locator('option')).toHaveCount(app === 'lines' ? 3 : 2);
      await expect(second.getByTestId('details-ai-proposal-notes')).toBeVisible();
      // Analizar no creó nada.
      expect(await created(app, id, tag)).toEqual([]);
      // Los campos de una línea del panel compacto de Lines miden 28px con el mouse y 40px con el dedo (ui.css): se
      // miden los botones y el campo de notas.
      if (width === 390) {
        for (const b of [first.getByTestId('details-ai-create'), first.getByTestId('details-ai-dismiss'), second.getByTestId('details-ai-proposal-notes')]) {
          expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(40);
        }
      }
      // Se cambia el título y se aprueba (dos clics seguidos crean uno solo): queda el link.
      await first.getByTestId('details-ai-proposal-title').fill(`Pasar el precio ${tag}`);
      await first.getByTestId('details-ai-create').dblclick();
      await expect(first.getByTestId('details-ai-created-link')).toContainText(`Pasar el precio ${tag}`);
      await expect.poll(() => created(app, id, tag)).toEqual([`Pasar el precio ${tag}`]);
      if (width === 390) expect((await first.getByTestId('details-ai-created-link').boundingBox())!.height).toBeGreaterThanOrEqual(40);
      if (width === 1280) await shots(page, `${app}-ai-proposals-${width}`);
      // Descartar la saca sin crear nada.
      await second.getByTestId('details-ai-dismiss').click();
      await expect(rows).toHaveCount(1);
      expect(await created(app, id, tag)).toEqual([`Pasar el precio ${tag}`]);
      // Otra pasada: lo creado se muestra creado (no se ofrece de nuevo) y lo descartado vuelve; se crea como tarea.
      await tab.getByTestId('details-ai-run').click();
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toHaveAttribute('data-state', 'created');
      await expect(rows.nth(1)).toHaveAttribute('data-state', 'open');
      await rows.nth(1).getByTestId('details-ai-proposal-title').fill(`Confirmar la dirección ${tag}`);
      await rows.nth(1).getByTestId('details-ai-create').click();
      await expect(rows.nth(1).getByTestId('details-ai-created-link')).toContainText(`Confirmar la dirección ${tag}`);
      await expect.poll(async () => (await created(app, id, tag)).sort()).toEqual([`Confirmar la dirección ${tag}`, `Pasar el precio ${tag}`]);

      // Preguntar: Enter pregunta; las sugeridas preguntan de una. El modelo falso dice cuántos mensajes leyó.
      const ask = tab.getByTestId('details-ai-ask');
      await ask.getByTestId('details-ai-question').fill('¿Qué pidió?');
      await ask.getByTestId('details-ai-question').press('Enter');
      await expect(ask.getByTestId('details-ai-answer')).toHaveCount(1);
      await expect(ask.getByTestId('details-ai-answer').first()).toContainText('3 messages read');
      await expect(ask.getByTestId('details-ai-answer').first()).toContainText('Question: ¿Qué pidió?');
      await expect(ask.getByTestId('details-ai-question')).toHaveValue('');
      await ask.getByTestId('details-ai-suggest-pending').click();
      await expect(ask.getByTestId('details-ai-answer')).toHaveCount(2);
      expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
      if (width === 390) {
        for (const b of [ask.getByTestId('details-ai-ask-go'), ask.getByTestId('details-ai-suggest-summary'), ask.getByTestId('details-ai-question')]) {
          expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(40);
        }
      }
      if (width === 1280) {
        await ask.scrollIntoViewIfNeeded();
        await shots(page, `${app}-ai-ask-${width}`);
      }
      // Nada salió a WhatsApp.
      if (app === 'lines') {
        const r = (await (await request.get(`/api/groups/chats/${id}/messages?limit=60`)).json()) as { messages: Array<{ direction: string }> };
        expect(r.messages.filter((m) => m.direction === 'out')).toEqual([]);
      } else {
        const r = (await (await request.get(`/api/inbox/threads/${id}`)).json()) as { messages: Array<{ fromMe: boolean }> };
        expect(r.messages.filter((m) => m.fromMe)).toEqual([]);
      }
      expect(errors).toEqual([]);
    });
  }

  for (const width of [1280, 390]) {
    test(`${app}: un seguimiento propuesto como issue de Track, en el team elegido y con link al chat (${width})`, async ({ page, request }) => {
      const errors = watchErrors(page);
      await page.setViewportSize({ width, height: 844 });
      const tag = uid();
      // Dos teams: el issue va al que se elige, no al primero.
      const teams: Array<{ id: string; name: string }> = [];
      for (const n of ['A', 'B']) {
        const res = await request.post('/api/track/projects', { data: { name: `Soporte ${n} ${tag}` } });
        expect(res.ok(), await res.text()).toBe(true);
        teams.push((await res.json()) as { id: string; name: string });
      }
      const id = app === 'lines' ? await linesChat(request, tag) : await inboxChat(request, tag);
      const tab = await openAiTab(page, app, id);
      await tab.getByTestId('details-ai-range').locator('[data-range="7"]').click();
      await tab.getByTestId('details-ai-run').click();
      const rows = tab.getByTestId('details-ai-proposals').getByTestId('details-ai-proposal');
      await expect(rows).toHaveCount(2);
      const first = rows.nth(0);
      // Elegir issue: aparece el team (cargado de Track) y las notas, que van a la descripción.
      await first.getByTestId('details-ai-proposal-kind').selectOption('issue');
      await expect(first).toHaveAttribute('data-kind', 'issue');
      const team = first.getByTestId('details-ai-proposal-team');
      await expect(team).toBeVisible();
      await expect(team.locator(`option[value="${teams[1].id}"]`)).toHaveCount(1);
      await team.selectOption(teams[1].id);
      await expect(first.getByTestId('details-ai-proposal-notes')).toBeVisible();
      await first.getByTestId('details-ai-proposal-title').fill(`Precio anual ${tag}`);
      await first.getByTestId('details-ai-proposal-notes').fill(`Notas del issue ${tag}`);
      expect(await noSideScroll(page)).toBeLessThanOrEqual(1);
      // Los selectores son campos de una línea (28px con el mouse, 40px con el dedo, ui.css): se mide el botón.
      if (width === 390) expect((await first.getByTestId('details-ai-create').boundingBox())!.height).toBeGreaterThanOrEqual(40);
      if (process.env.L2_SHOTS) {
        await first.scrollIntoViewIfNeeded();
        await shots(page, `${app}-ai-issue-${width}`);
      }
      // Nada en Track hasta aprobarlo.
      const issues = async () => {
        const db = e2eDb();
        try {
          const res = await db.execute({ sql: 'SELECT project_id, title, description FROM track_issues WHERE title LIKE ?', args: [`% ${tag}`] });
          return res.rows.map((r) => ({ team: String(r.project_id), title: String(r.title), description: String(r.description) }));
        } finally {
          db.close();
        }
      };
      expect(await issues()).toEqual([]);
      // Dos clics seguidos crean uno solo; queda el link al issue.
      await first.getByTestId('details-ai-create').dblclick();
      const link = first.getByTestId('details-ai-created-link');
      await expect(link).toContainText(`Precio anual ${tag}`);
      await expect(link).toHaveAttribute('href', /\/app\/track\/issue\/[A-Z0-9]+-\d+$/);
      await expect.poll(async () => (await issues()).length).toBe(1);
      const [issue] = await issues();
      expect(issue.team).toBe(teams[1].id);
      expect(issue.description).toContain(`Notas del issue ${tag}`);
      expect(issue.description).toContain(app === 'lines' ? `/app/lines/inbox/${id}` : `/app/inbox?t=${id}`);
      // Otra pasada: lo creado se muestra creado.
      await tab.getByTestId('details-ai-run').click();
      await expect(rows.nth(0)).toHaveAttribute('data-state', 'created');
      await expect(rows.nth(0).getByTestId('details-ai-created-link')).toContainText(`Precio anual ${tag}`);
      // El link abre el issue en Track.
      await rows.nth(0).getByTestId('details-ai-created-link').click();
      await expect(page).toHaveURL(/\/app\/track\/issue\//);
      expect(await issues()).toHaveLength(1);
      expect(errors).toEqual([]);
    });
  }

  test(`${app}: con la IA apagada, la pestaña lo dice y no ofrece resumir`, async ({ page, request, context }) => {
    await page.setViewportSize({ width: 1280, height: 844 });
    const id = app === 'lines' ? await linesChat(request, uid()) : await inboxChat(request, uid());
    await context.addCookies([{ name: apps[app].cookie, value: 'off', domain: 'localhost', path: '/' }]);
    const tab = await openAiTab(page, app, id);
    await expect(tab.getByTestId('details-ai-off')).toBeVisible();
    await expect(tab.getByTestId('details-ai-run')).toHaveCount(0);
    // Y la ruta tampoco llama a nada.
    const res = await page.request.post(app === 'lines' ? `/api/groups/chats/${id}/summary` : `/api/inbox/threads/${id}/wa`, {
      data: app === 'lines' ? { kind: 'insights', range: { kind: 'days', days: 7 } } : { action: 'insights', range: { kind: 'days', days: 7 } },
    });
    expect(res.status()).toBe(503);
    expect(((await res.json()) as { error: string }).error).toBe('ai_disabled');
  });
}
