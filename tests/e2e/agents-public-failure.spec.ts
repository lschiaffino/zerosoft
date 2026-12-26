import { e2eDb } from './helpers/db';
import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * Agents: el modelo falla en la página pública /a/<handle> (cuenta sin
 * créditos, simulada con "/fail credits" en el modelo falso de
 * lib/agents-ai.ts). El visitante ve un mensaje genérico, nunca la
 * configuración del dueño; si el agente no deriva, el dueño recibe un aviso.
 */

const BASE = Number(process.env.E2E_PORT) || 3210;
const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

async function publicAgent(request: APIRequestContext, enabled: string[]): Promise<{ id: string; handle: string }> {
  const { id } = await ok<{ id: string }>(request.post('/api/agents', { data: { name: `Failing ${uid()}` } }));
  const { agent } = await ok<{ agent: { tools: Record<string, unknown> } }>(request.get(`/api/agents/${id}`));
  const handle = `fail-${uid()}`;
  await ok(request.patch(`/api/agents/${id}`, { data: { publicHandle: handle, tools: { ...agent.tools, enabled } } }));
  return { id, handle };
}

async function notices(agentId: string) {
  const db = e2eDb();
  try {
    return (await db.execute({ sql: "SELECT body FROM notifications WHERE source_type = 'agent_public_failure' AND source_id = ?", args: [agentId] })).rows;
  } finally {
    db.close();
  }
}

for (const width of [1280, 390]) {
  test(`sin créditos: el visitante ve un mensaje genérico y el dueño recibe un aviso (${width}px)`, async ({ browser, request }) => {
    const { id, handle } = await publicAgent(request, []);
    // El visitante, sin sesión.
    const ctx = await browser.newContext({ baseURL: `http://localhost:${BASE}`, viewport: { width, height: 800 } });
    await ctx.addCookies([{ name: 'agents_ai_fake', value: 'on', url: `http://localhost:${BASE}` }]);
    const page = await ctx.newPage();
    await page.goto(`/en/a/${handle}`, { waitUntil: 'networkidle' });
    const box = page.getByRole('textbox');
    await box.fill('/fail credits');
    await box.press('Enter');
    // Dentro de <main>: fuera está el anunciador de rutas de Next, que también es role=alert.
    const alert = page.getByRole('main').getByRole('alert');
    await expect(alert).toBeVisible({ timeout: 30_000 });
    // Nada de la configuración del dueño (créditos, Gateway, modelo).
    await expect(alert).not.toContainText(/credit|gateway|model/i);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);

    // Un segundo visitante que falla no repite el aviso mientras siga sin leer.
    await box.fill('/fail credits');
    await box.press('Enter');
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(2, { timeout: 30_000 });
    await expect.poll(async () => (await notices(id)).length).toBe(1);
    expect(String((await notices(id))[0].body)).toMatch(/credits/i);
    await ctx.close();
  });
}

test('con derivación activa, el visitante pasa a una persona y no hay aviso de caída', async ({ browser, request }) => {
  const { id, handle } = await publicAgent(request, ['handoff_to_human']);
  const ctx = await browser.newContext({ baseURL: `http://localhost:${BASE}` });
  await ctx.addCookies([{ name: 'agents_ai_fake', value: 'on', url: `http://localhost:${BASE}` }]);
  const page = await ctx.newPage();
  await page.goto(`/en/a/${handle}`, { waitUntil: 'networkidle' });
  const box = page.getByRole('textbox');
  await box.fill('/fail credits');
  await box.press('Enter');
  // La derivación muestra el aviso de que responde una persona, sin error.
  await expect(page.getByRole('main').getByRole('status')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
  expect(await notices(id)).toHaveLength(0);
  // Al volver, la conversación guardada en el navegador se recupera del servidor (sigue derivada).
  await page.reload({ waitUntil: 'networkidle' });
  await expect(page.getByRole('main').getByRole('status')).toBeVisible({ timeout: 30_000 });
  await ctx.close();
});
