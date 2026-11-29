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

// Intentos de que el navegador de quien mira pida algo afuera mientras se dibuja: un nodo con imagen, etiquetas
// HTML prendidas con una directiva (con una imagen adentro) y CSS del tema con url().
const LEAKY = [
  '```mermaid\nflowchart TD\n  A@{ img: "https://leak-img.invalid/p.png", label: "x" } --> B\n```',
  '```mermaid\n%%{init: {"htmlLabels": true, "flowchart": {"htmlLabels": true}}}%%\nflowchart TD\n  A["<img src=https://leak-html.invalid/p.png>"] --> B\n```',
  '```mermaid\n---\nconfig:\n  themeCSS: "div, g { background: url(https://leak-css.invalid/a.png) }"\n  htmlLabels: true\n---\nflowchart TD\n  A["<b>bold</b>"] --> B\n```',
  '```mermaid\nsequenceDiagram\n  participant A\n  properties A: {"icon": "https://leak-seq.invalid/i.png"}\n  A->>A: hi\n```',
  '```mermaid\narchitecture-beta\n  service s1 "<img src=https://leak-arch.invalid/a.png>"[T]\n```',
  '```mermaid\nsequenceDiagram properties A: {"icon": "https://leak-seq2.invalid/i.png"}\n  A->>A: hi\n```',
  '```mermaid\nstateDiagram-v2\n  classDef c mask-image:url(https://leak-css2.invalid/m.png)\n  A --> B\n  class A c\n```',
  '```mermaid\nstateDiagram-v2\n  classDef c mask-image:u\\rl(https://leak-css3.invalid/m.png)\n  A --> B\n  class A c\n```',
];

/** Textos que piden algo afuera, mandados directo al iframe (sin los filtros de la página): su política los frena. */
const RAW = [
  'stateDiagram-v2\n  classDef c mask-image:u\\rl(https://raw-esc.invalid/m.png)\n  A --> B\n  class A c',
  'stateDiagram-v2\n  classDef c fill:url(https://raw-url.invalid/m.png)\n  A --> B\n  class A c',
  'sequenceDiagram\n  participant A\n  properties A: {"icon": "https://raw-seq.invalid/i.png"}\n  A->>A: hi',
  '%%{init: {"htmlLabels": true}}%%\nflowchart TD\n  A["<img src=https://raw-html.invalid/p.png>"] --> B',
];

/**
 * Falla el test si algo abre un diálogo (alert), si un pedido a un host .invalid llega a la red (desde la página o
 * desde el iframe que dibuja) o si queda un SVG de Mermaid en la página.
 */
async function guard(page: Page) {
  const dialogs: string[] = [];
  const leaks: string[] = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    void d.dismiss();
  });
  await page.context().route(/\.invalid\//, (route) => {
    leaks.push(route.request().url());
    return route.abort();
  });
  return {
    async check() {
      expect(dialogs).toEqual([]);
      expect(leaks).toEqual([]);
      expect(await page.locator('svg[id^="zs-mermaid"], svg[aria-roledescription]').count()).toBe(0);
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
  for (const [i, leak] of LEAKY.entries()) await ok(request.post(`/api/track/issues/${issue.id}/comments`, { data: { body: `Leaky ${i}\n\n${leak}` } }));
  await ok(request.post(`/api/track/issues/${issue.id}/comments`, { data: { body: `Same flow\n\n${DIAGRAM}` } }));
  const g = await guard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/issues/${issue.id}`, { waitUntil: 'networkidle' });

  // Descripción (editor): el diagrama debajo del código, que sigue editable.
  const preview = page.locator('.rt-mermaid-preview');
  await expectDiagram(preview);
  await expect(page.locator('pre[data-lang="mermaid"]')).toBeVisible();
  // Comentario (Markdown): el diagrama en lugar del código.
  const comments = page.locator('.track-activity-comment');
  await expectDiagram(comments.filter({ hasText: 'Same flow' }));
  // El código queda solo para lectores de pantalla (oculto a la vista, 1 px): el diagrama lo reemplaza.
  const hiddenCode = comments.filter({ hasText: 'Same flow' }).locator('.track-mermaid[data-mermaid="ok"] > pre');
  await expect(hiddenCode).toHaveCount(1);
  expect((await hiddenCode.boundingBox())?.height ?? 0).toBeLessThanOrEqual(1);
  await shot(page, 'mermaid-issue-1280');

  // El hostil: dibujado sin HTML ni clics, o como código con el aviso; nunca un alert.
  const hostile = comments.filter({ hasText: 'Hostile one' });
  await expect(hostile.locator('[data-mermaid="ok"], [data-mermaid="error"]')).toHaveCount(1, { timeout: 20_000 });
  // Los que pedirían algo afuera se muestran como código (con el aviso), sin pedir nada.
  for (let i = 0; i < LEAKY.length; i++) {
    await expect(comments.filter({ hasText: `Leaky ${i}` }).locator('[data-mermaid="ok"], [data-mermaid="error"]')).toHaveCount(1, { timeout: 20_000 });
  }
  await g.check();

  // Escribir en la descripción guarda el texto, nunca la vista del diagrama.
  const code = page.locator('pre[data-lang="mermaid"]');
  await code.click();
  await page.keyboard.press('End');
  await page.keyboard.type(` saved-${tag}`);
  await code.blur();
  const saved = async () => ((await (await request.get(`/api/track/issues/${issue.id}`)).json()) as { description: string }).description;
  await expect.poll(saved, { timeout: 15_000 }).toContain(`saved-${tag}`);
  expect(await saved()).not.toMatch(/data:image|rt-mermaid|<img/);
});

test('el iframe que dibuja no pide nada a la red, aunque le llegue un texto que lo intenta, y solo escucha su canal', async ({ page }) => {
  const g = await guard(page);
  await page.goto('/en/app/track', { waitUntil: 'networkidle' });
  const { results, direct, nonce } = await page.evaluate(async (texts) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.src = '/sandbox/mermaid.html#n0nce42';
    frame.style.cssText = 'position:fixed;left:-10000px;width:1200px;height:800px';
    const out: Array<{ id: string; svg: boolean; error: string | null }> = [];
    const types = ['stateDiagram', 'state', 'sequence', 'flowchart', 'flowchart-v2'];
    const secure = ['secure', 'securityLevel'];
    // El iframe abre un canal y se lo pasa a la página (con el número del fragmento): los textos van solo por ahí.
    let direct = 0;
    let nonce = '';
    const port = await new Promise<MessagePort>((resolve) => {
      window.addEventListener('message', (e) => {
        if (e.source !== frame.contentWindow) return;
        const d = e.data as { type?: string; id?: string; nonce?: string };
        if (d.id === 'direct') direct++;
        if (d.type === 'zs-mermaid-ready' && e.ports[0]) {
          nonce = d.nonce ?? '';
          resolve(e.ports[0]);
        }
      });
      document.body.appendChild(frame);
    });
    // Un texto mandado a la ventana del iframe (no por el canal) no se dibuja: no escucha a nadie más (ni contesta
    // por el canal ni a la ventana).
    port.onmessage = (m) => {
      const d = m.data as { type: string; id: string; svg?: string | null; error?: string | null };
      if (d.id === 'direct') direct++;
      else out.push({ id: d.id, svg: Boolean(d.svg), error: d.error ?? null });
    };
    frame.contentWindow!.postMessage({ type: 'zs-mermaid-render', id: 'direct', text: 'graph TD\n  A --> B', theme: 'light', types, secure }, '*');
    texts.forEach((text, i) => port.postMessage({ type: 'zs-mermaid-render', id: String(i), text, theme: 'light', types, secure }));
    await new Promise<void>((resolve) => {
      const check = () => (out.length === texts.length ? resolve() : setTimeout(check, 100));
      check();
    });
    await new Promise((r) => setTimeout(r, 1000));
    return { results: out, direct, nonce };
  }, RAW);
  expect(direct).toBe(0);
  expect(nonce).toBe('n0nce42');
  expect(results).toHaveLength(RAW.length);
  // Dibujó (los pedidos los frenó la política del iframe, no un filtro) y nada llegó a la red.
  expect(results.filter((r) => r.svg).length).toBeGreaterThan(0);
  await page.waitForTimeout(1000);
  await g.check();
});

test('project: el diagrama de un update se ve en Updates', async ({ page, request }) => {
  const tag = uid();
  const plan = await ok<{ plan?: { id: string }; id?: string }>(request.post('/api/track/plans', { data: { name: `Flow ${tag}` } }));
  const planId = (plan.plan?.id ?? plan.id)!;
  await ok(request.post(`/api/track/plans/${planId}/updates`, { data: { health: 'on_track', body: `Where we are\n\n${DIAGRAM}` } }));
  const g = await guard(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`/en/app/track/projects/${planId}?tab=updates`, { waitUntil: 'networkidle' });
  await expectDiagram(page.locator('.tp-updates'));
  await g.check();
});

test('Docs: un bloque de código en Mermaid muestra el diagrama debajo', async ({ page, request }) => {
  const doc = await ok<{ id: string }>(request.post('/api/docs/pages', { data: { title: `Diagram ${uid()}` } }));
  const res = await request.patch(`/api/docs/pages/${doc.id}`, {
    data: { content: [{ id: 'm1', type: 'code', language: 'Mermaid', content: 'graph LR\n  A[Draft] --> B[Review] --> C[Published]' }] },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  const g = await guard(page);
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
    // Ancho propio: se desplaza dentro de su marco en vez de achicarse hasta no leerse.
    const img = page.locator('.rt-mermaid-preview').getByTestId('mermaid-diagram').first();
    expect(await img.evaluate((el) => el.getBoundingClientRect().width)).toBeGreaterThan(PHONE.width);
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
