import { expect, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';
import { settle } from './responsive-audit';

/**
 * Track: comentarios y reacciones en los updates de initiatives, como en
 * Linear. En un update se abre la conversación, se responde (Enter envía),
 * se reacciona al update y al comentario, y queda al recargar. A 1280 y a 390
 * sin scroll lateral, con los controles dentro de la pantalla, en los cinco
 * aspectos, claro y oscuro.
 */

const uid = () => Math.random().toString(36).slice(2, 8);
const SHOTS = process.env.E2E_SHOTS_DIR ?? (process.env.CI ? 'e2e-results/shots' : '');
const LOOKS = ['current', 'lines', 'classic', 'liquid', 'retro'] as const;

async function ok<T>(res: ReturnType<APIRequestContext['post']>): Promise<T> {
  const r = await res;
  expect(r.ok(), await r.text()).toBeTruthy();
  return (await r.json()) as T;
}

async function looks(page: Page, width: number, controls: Locator[]) {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const look of LOOKS) {
      await page.evaluate((l) => document.documentElement.setAttribute('data-look', l), look);
      await settle(page);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
      for (const c of controls) {
        await c.scrollIntoViewIfNeeded();
        const box = await c.boundingBox();
        expect(box, 'visible').not.toBeNull();
        expect(box!.x).toBeGreaterThanOrEqual(0);
        expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
      }
      if (SHOTS) await page.screenshot({ path: `${SHOTS}/track-initiative-update-comments-${width}-${look}-${scheme}.png` });
    }
  }
  await page.evaluate(() => document.documentElement.removeAttribute('data-look'));
  await page.emulateMedia({ colorScheme: 'light' });
}

for (const width of [1280, 390]) {
  test(`initiative: comentar y reaccionar en un update (${width})`, async ({ page, request }) => {
    test.setTimeout(240_000);
    test.slow(process.env.E2E_DEV === '1');
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    await page.setViewportSize({ width, height: 900 });
    const ini = await ok<{ id: string }>(request.post('/api/track/initiatives', { data: { name: `Talk ${uid()}` } }));
    const update = await ok<{ id: string }>(
      request.post(`/api/track/initiatives/${ini.id}/updates`, { data: { health: 'at_risk', body: 'Vendor is two weeks late.' } }),
    );

    await page.goto(`/en/app/track/initiatives/${ini.id}`);
    const item = page.getByTestId('tp-ini-update');
    await expect(item).toHaveCount(1);
    const toggle = item.getByTestId('tp-update-comments');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');

    // Responder con Enter; sin texto no envía.
    const reply = item.getByTestId('tp-update-reply');
    await expect(item.getByTestId('tp-update-reply-send')).toBeDisabled();
    await reply.fill('Can we ship phase one without them?');
    const posted = page.waitForResponse(
      (r) => new URL(r.url()).pathname === `/api/track/initiative-updates/${update.id}/comments` && r.request().method() === 'POST',
    );
    await reply.press('Enter');
    expect((await posted).status()).toBe(201);
    const comment = item.getByTestId('tp-update-comment');
    await expect(comment).toHaveCount(1);
    await expect(comment).toContainText('Can we ship phase one');
    await expect(reply).toHaveValue('');

    // Reacción en el update (el primer grupo de reacciones es el del update).
    const updateReactions = item.locator('.tp-reactions').first();
    await updateReactions.getByRole('button', { name: 'Add reaction' }).click();
    await page.getByRole('menuitem').first().click();
    await expect(updateReactions.getByTestId('tp-reaction')).toHaveCount(1);
    await expect(updateReactions.getByTestId('tp-reaction')).toHaveAttribute('aria-pressed', 'true');

    // Reacción en el comentario.
    await comment.getByRole('button', { name: 'Add reaction' }).click();
    await page.getByRole('menuitem').nth(1).click();
    await expect(comment.getByTestId('tp-reaction')).toHaveCount(1);

    // Las reacciones arrancan donde arranca el texto (del update y del comentario), sin sangría de más.
    const leftOf = async (l: Locator) => (await l.boundingBox())!.x;
    expect(Math.abs((await leftOf(updateReactions.getByTestId('tp-reaction'))) - (await leftOf(item.locator('.tp-update-body').first())))).toBeLessThanOrEqual(1);
    expect(Math.abs((await leftOf(comment.getByTestId('tp-reaction'))) - (await leftOf(comment.locator('.tp-comment-body'))))).toBeLessThanOrEqual(1);

    await looks(page, width, [toggle, reply, updateReactions.getByTestId('tp-reaction'), comment.getByTestId('tp-reaction')]);

    // Al recargar: la cuenta de comentarios en el botón y las reacciones siguen.
    await page.reload();
    await expect(item.getByTestId('tp-update-comments')).toHaveAttribute('aria-expanded', 'false');
    await expect(item.locator('.tp-reactions').first().getByTestId('tp-reaction')).toHaveCount(1);
    await item.getByTestId('tp-update-comments').click();
    await expect(item.getByTestId('tp-update-comment')).toHaveCount(1);
    await expect(item.getByTestId('tp-update-comment').getByTestId('tp-reaction')).toHaveCount(1);

    // Sacar la reacción del update con un clic.
    await item.locator('.tp-reactions').first().getByTestId('tp-reaction').click();
    await expect(item.locator('.tp-reactions').first().getByTestId('tp-reaction')).toHaveCount(0);

    // Borrar el comentario propio.
    await item.getByTestId('tp-update-comment').getByRole('button', { name: 'Delete' }).click();
    await expect(item.getByTestId('tp-update-comment')).toHaveCount(0);
    const left = await ok<{ rows: unknown[] }>(request.get(`/api/track/initiative-updates/${update.id}/comments`));
    expect(left.rows).toHaveLength(0);
    expect(errors).toEqual([]);
  });
}
