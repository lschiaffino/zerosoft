import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { PHONE, settle } from './responsive-audit';

/**
 * Diagramas Mermaid: en la descripción de un issue (editor), en un comentario
 * (Markdown), en el update de un project y en un bloque de código de Docs. Se
 * dibujan en el cliente como imagen (data:image/svg+xml): nada de SVG en la
 * página, ningún script corre aunque el texto lo intente, y la vista no se
 * guarda en la descripción. A 390 sin scroll lateral; capturas en los cinco
 * aspectos.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false });
}

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

const DIAGRAM = '```mermaid\ngraph TD\n  Start[Request] --> Review{Approved?}\n  Review -->|yes| Ship[Ship it]\n  Review -->|no| Fix[Fix]\n```';
// Intentos de inyección: HTML en una etiqueta, un clic con callback y una directiva que pide "loose".
const HOSTILE =
  '```mermaid\n%%{init: {"securityLevel": "loose"}}%%\ngraph TD\n  A["<img src=x onerror=alert(1)>"] --> B["<script>alert(2)</script>"]\n  click A call alert(3)\n  click B "javascript:alert(4)"\n```';

/** Falla el test si algo abre un diálogo (alert) o si aparece un SVG de Mermaid en la página. */
function guard(page: Page) {
  const dialogs: string[] = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  return {
    async check() {
      expect(dialogs).toEqual([]);
      expect(await page.locator('svg[id^="zs-mermaid"], svg[aria-roledescription]').count()).toBe(0);
      expect(await page.evaluate(() => Boolean((window as unknown as { __pwned?: boolean }).__pwned))).toBe(false);
    },
  };
}

async function expectDiagram(scope: ReturnType<Page['locator']>) {
  const img = scope.getByTestId('mermaid-diagram').first();
  await expect(img).toBeVisible({ timeout: 20_000 });
  expect(await img.getAttribute('src')).toMatch(/^data:image\/svg\+xml/);
  expect(await img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
}

test.beforeEach(() => {
  test.slow();
});

test('issue: el diagrama de la descripción y el de un comentario se ven; el hostil no corre nada y la vista no se guarda', async ({ page, request }) => {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `Mermaid ${tag}` } }));
  const description = `Flow for ${tag}\n\n${DIAGRAM}`;
  const issue = await ok<{ id: string; description: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Diagram ${tag}`, description } }));
  await ok(request.post(`/api/track/issues/${issue.id}/comments`, { data: { body: `Hostile one\n\n${HOSTILE}` } }));
  await ok(request.post(`/api/track/issues/${issue.id}/comments`, { data: { body: `Same flow\n\n${DIAGRAM}` } }));
  const g = guard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });

  // Descripción (editor): el diagrama debajo del código, que sigue editable.
  const preview = page.locator('.rt-mermaid-preview');
  await expectDiagram(preview);
  await expect(page.locator('pre[data-lang="mermaid"]')).toBeVisible();
  // Comentario (Markdown): el diagrama en lugar del código.
  const comments = page.locator('.track-activity-comment');
  await expectDiagram(comments.filter({ hasText: 'Same flow' }));
  await expect(comments.filter({ hasText: 'Same flow' }).locator('pre')).toBeHidden();
  await shot(page, 'mermaid-issue-1280');

  // El hostil: dibujado sin HTML ni clics, o como código con el aviso; nunca un alert.
  const hostile = comments.filter({ hasText: 'Hostile one' });
  await expect(hostile.locator('[data-mermaid="ok"], [data-mermaid="error"]')).toHaveCount(1, { timeout: 20_000 });
  await g.check();

  // Escribir en la descripción no guarda la vista del diagrama.
  await page.locator('pre[data-lang="mermaid"]').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' ');
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await expect
    .poll(async () => ((await (await request.get(`/api/track/issues/${issue.id}`)).json()) as { description: string }).description, { timeout: 15_000 })
    .not.toMatch(/data:image|rt-mermaid|<img/);
});

test('project: el diagrama de un update se ve en Updates', async ({ page, request }) => {
  const tag = uid();
  const plan = await ok<{ plan?: { id: string }; id?: string }>(request.post('/api/track/plans', { data: { name: `Flow ${tag}` } }));
  const planId = (plan.plan?.id ?? plan.id)!;
  await ok(request.post(`/api/track/plans/${planId}/updates`, { data: { health: 'on_track', body: `Where we are\n\n${DIAGRAM}` } }));
  const g = guard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/projects/${planId}?tab=updates`, { waitUntil: 'networkidle' });
  await expectDiagram(page.locator('.tp-updates'));
  await g.check();
});

test('Docs: un bloque de código en Mermaid muestra el diagrama debajo', async ({ page, request }) => {
  const doc = await ok<{ id: string }>(request.post('/api/docs/pages', { data: { title: `Diagram ${uid()}` } }));
  const res = await request.patch(`/api/docs/pages/${doc.id}`, {
    data: { content: [{ id: 'm1', type: 'code', language: 'Mermaid', content: 'graph LR\n  A[Draft] --&gt; B[Review] --&gt; C[Published]' }] },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  const g = guard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/docs/${doc.id}`, { waitUntil: 'networkidle' });
  await expectDiagram(page.locator('.docs-mermaid'));
  await shot(page, 'mermaid-docs-1280');
  await g.check();
});

test('390: la descripción con un diagrama ancho no tiene scroll lateral, en los cinco aspectos', async ({ browser, request, baseURL }) => {
  const tag = uid();
  const team = await ok<{ id: string }>(request.post('/api/track/projects', { data: { name: `MermaidP ${tag}` } }));
  const wide = '```mermaid\ngraph LR\n  A[One step] --> B[Second step] --> C[Third step] --> D[Fourth step] --> E[Fifth step] --> F[Done]\n```';
  const issue = await ok<{ id: string }>(request.post(`/api/track/projects/${team.id}/issues`, { data: { title: `Wide ${tag}`, description: wide } }));
  const ctx = await browser.newContext({ baseURL, viewport: PHONE, hasTouch: true, isMobile: true });
  try {
    const page = await ctx.newPage();
    await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });
    await expectDiagram(page.locator('.rt-mermaid-preview'));
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const look of LOOKS) {
        await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
        await settle(page);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        await shot(page, `mermaid-issue-390-${look}-${scheme}`);
      }
    }
  } finally {
    await ctx.close();
  }
});
