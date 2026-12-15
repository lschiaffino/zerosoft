import { createHmac } from 'crypto';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { settle } from './responsive-audit';

/**
 * Track › Ajustes › Integraciones › Microsoft Teams (TRACK_MSTEAMS_FAKE):
 * sumar un canal con su webhook, probarlo, quitarlo, y la entrada desde Teams
 * (URL de callback, token, una mención firmada que crea el issue). En los
 * cinco aspectos, claro y oscuro, a 1280 y 390, sin scroll lateral.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;
const HOOK = 'https://acme.webhook.office.com/webhookb2/e2e/IncomingWebhook/1/2';
const TOKEN = Buffer.from('e2e-msteams-token-0123456789abcdef').toString('base64');

async function ok<T>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function newProject(request: APIRequestContext, name: string) {
  return ok<{ id: string; slug: string }>(request.post('/api/track/projects', { data: { name } }));
}

async function noHorizontalScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow).toBeLessThanOrEqual(1);
}

test('Microsoft Teams: canal con aviso de prueba y mención que crea un issue', async ({ page, request }) => {
  // Cinco aspectos, claro y oscuro, dos anchos: el recorrido es largo.
  test.setTimeout(600_000);
  const team = await ok<{ id: string }>(request.post('/api/teams', { data: { name: `MS ${uid()}` } }));
  await ok(request.post('/api/teams/switch', { data: { teamId: team.id } }));
  try {
    const project = await newProject(request, `Teams ${uid()}`);
    await page.goto('/en/app/track/settings?tab=integrations');
    const section = page.getByTestId('track-msteams-settings');
    const note = page.getByTestId('track-msteams-note');
    // La primera visita compila la página y sus rutas en next dev: se espera más.
    await expect(section).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('track-msteams-empty')).toBeVisible();

    const form = page.getByTestId('track-msteams-add-form');
    await form.getByLabel('Team', { exact: true }).selectOption(project.id);
    await form.getByLabel('Channel name').fill('Engineering');
    // Una URL que no es de Microsoft se rechaza con un mensaje claro.
    await form.getByLabel('Webhook URL').fill('https://example.com/hook');
    // La primera llamada compila la ruta en next dev: se espera la respuesta.
    const rejected = page.waitForResponse((r) => r.url().endsWith('/api/track/integrations/msteams') && r.request().method() === 'POST', { timeout: 120_000 });
    await page.getByTestId('track-msteams-add').click();
    expect((await rejected).status()).toBe(400);
    await expect(note).toHaveAttribute('role', 'alert');
    await expect(page.getByTestId('track-msteams-channel')).toHaveCount(0);

    await form.getByLabel('Webhook URL').fill(HOOK);
    await page.getByTestId('track-msteams-add').click();
    const row = page.getByTestId('track-msteams-channel');
    await expect(row).toHaveCount(1);
    await expect(row).toContainText('acme.webhook.office.com');
    // La URL completa nunca vuelve al navegador.
    await expect(section).not.toContainText('webhookb2');
    await expect(form.getByLabel('Webhook URL')).toHaveValue('');

    await row.getByTestId('track-msteams-test').click();
    await expect(note).toHaveAttribute('role', 'status');
    await expect(note).toContainText('Engineering');

    // Entrada desde Teams: activar, ver la URL de callback, pegar el token.
    await page.getByTestId('track-msteams-enable').click();
    await expect(page.getByTestId('track-msteams-outgoing-state')).toBeVisible();
    const callback = (await page.getByTestId('track-msteams-callback').textContent()) ?? '';
    expect(callback).toContain('/api/track/msteams/outgoing?i=');
    await page.locator('#msteams-default-project').selectOption(project.id);
    await expect(page.locator('#msteams-default-project')).toHaveValue(project.id);
    await page.getByLabel('Security token').fill(TOKEN);
    await page.getByTestId('track-msteams-save-token').click();
    await expect(page.getByLabel('Security token')).toHaveAttribute('placeholder', /•/);
    await expect(page.getByLabel('Security token')).toHaveValue('');

    // Una mención firmada como la firma Teams crea el issue y contesta con el link.
    const body = JSON.stringify({ type: 'message', text: '<at>Track</at> Teams e2e issue', from: { id: '29:1', name: 'E2E' } });
    const sig = `HMAC ${createHmac('sha256', Buffer.from(TOKEN, 'base64')).update(body, 'utf8').digest('base64')}`;
    const path = new URL(callback).pathname + new URL(callback).search;
    const res = await request.post(path, { data: body, headers: { authorization: sig, 'content-type': 'application/json' } });
    expect(res.ok()).toBeTruthy();
    const reply = (await res.json()) as { text: string };
    const issueId = /\/app\/track\/issues\/([^)]+)\)/.exec(reply.text)?.[1];
    expect(issueId).toBeTruthy();
    const issue = await ok<{ issue?: { title: string }; title?: string }>(request.get(`/api/track/issues/${issueId}`));
    expect(issue.issue?.title ?? issue.title).toBe('Teams e2e issue');
    const forged = await request.post(path, { data: body, headers: { authorization: 'HMAC AAAA', 'content-type': 'application/json' } });
    expect(forged.status()).toBe(401);

    // El estado de la entrada y el log se actualizan al volver.
    await page.reload();
    await expect(page.getByTestId('track-msteams-outgoing-state')).toBeVisible();

    for (const size of [{ width: 1280, height: 860 }, { width: 390, height: 844 }]) {
      await page.setViewportSize(size);
      for (const scheme of ['light', 'dark'] as const) {
        await page.emulateMedia({ colorScheme: scheme });
        for (const look of LOOKS) {
          await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
          await settle(page);
          await noHorizontalScroll(page);
          await section.scrollIntoViewIfNeeded();
          if (SHOTS) await section.screenshot({ path: `${SHOTS}/track-msteams-${size.width}-${look}-${scheme}.png` });
        }
      }
    }
    await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
    await page.emulateMedia({ colorScheme: 'light' });
    await page.setViewportSize({ width: 1280, height: 860 });

    await row.getByTestId('track-msteams-remove').click();
    await expect(page.getByTestId('track-msteams-channel')).toHaveCount(0);
    page.once('dialog', (d) => void d.accept());
    await page.getByTestId('track-msteams-disconnect').click();
    await expect(page.getByTestId('track-msteams-enable')).toBeVisible();
    await request.delete(`/api/track/projects/${project.id}`);
  } finally {
    await request.post('/api/teams/switch', { data: { teamId: null } });
  }
});
