import { expect, test } from '@playwright/test';

/**
 * Crew: una tarea sin título toma la primera línea del pedido recortada a 80 caracteres. Si el corte caía en medio de un
 * emoji, la lista mostraba "�" al final del título. Una persona propia (cookie zs_e2e_as) para no tocar al usuario demo.
 */
test.setTimeout(240_000);

const uid = () => Math.random().toString(36).slice(2, 8);
const broken = /\ufffd|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

async function ok<T = Record<string, unknown>>(res: Promise<import('@playwright/test').APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

test('el título que sale de un pedido largo no termina en medio emoji', async ({ browser, baseURL }) => {
  const tag = uid();
  const email = `crew-emoji-${tag}@crew-emoji-e2e.test`;
  const ctx = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 } });
  await ctx.addCookies([{ name: 'zs_e2e_as', value: email, url: baseURL! }]);
  const r = ctx.request;
  await ok(r.post('/api/onboarding', { data: { kind: 'full', mode: 'team', name: 'Emoji', locale: 'en', apps: ['crew'] } }));
  await r.post('/api/tours', { data: { kind: 'off', off: true } });
  await ok(r.post('/api/fleet/connections', { data: { kind: 'github', token: `fake-${tag}`, repos: ['acme/web'] } }));
  // 79 caracteres y un emoji: el corte a 80 cae justo entre sus dos mitades.
  const head = `Task ${tag} `.padEnd(79, 'x');
  const { task } = await ok<{ task: { id: string; title: string } }>(r.post('/api/crew/tasks', { data: { repo: 'acme/web', prompt: `${head}🎉 and more\nDetails` } }));
  expect(task.title).toBe(head);
  expect(broken.test(task.title)).toBe(false);

  const page = await ctx.newPage();
  await page.goto('/en/app/crew/tasks', { waitUntil: 'networkidle' });
  const row = page.getByText(`Task ${tag}`, { exact: false }).first();
  await expect(row).toBeVisible({ timeout: 90_000 });
  expect(broken.test((await row.textContent()) ?? '')).toBe(false);
  await ctx.close();
});
