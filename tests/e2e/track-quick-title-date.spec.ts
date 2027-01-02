import { expect, test } from '@playwright/test';

/**
 * Track: en el composer, "@YYYY-MM-DD" en el título pone el vencimiento solo si el día existe. "@2026-02-30"
 * antes se guardaba como vencimiento (el server solo mira el formato) y la lista lo mostraba como 2 de marzo;
 * ahora queda en el título y el issue sale sin vencimiento. Un día real sigue funcionando.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

interface Issue {
  title: string;
  priority: string;
  due_date: string | null;
}

test('composer: un @día que no existe queda en el título, uno real pone el vencimiento', async ({ page, request }) => {
  const tag = uid();
  const team = (await (await request.post('/api/track/projects', { data: { name: `Quick dates ${tag}` } })).json()) as { id: string };
  await page.goto(`/en/app/track/team/${team.id}`);
  await page.waitForLoadState('networkidle');

  const compose = async (title: string) => {
    const qc = page.getByTestId('track-qc');
    // Sin hacer clic en la página (en desktop el clic podía caer en el sidebar): foco fuera de todo y "c".
    await expect(async () => {
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press('c');
      await expect(qc).toBeVisible({ timeout: 1500 });
    }).toPass({ timeout: 15_000 });
    await qc.locator('.track-qc-title').fill(title);
    await qc.getByTestId('track-qc-create').click();
    await expect(qc).toHaveCount(0);
  };

  const rows = async () =>
    ((await (await request.get(`/api/track/issues?projectId=${team.id}&pageSize=50`)).json()) as { rows: Issue[] }).rows;

  await compose(`Deploy ${tag} @2026-02-30 !high`);
  await expect.poll(async () => (await rows()).length).toBe(1);
  const bad = (await rows())[0];
  expect(bad.title).toBe(`Deploy ${tag} @2026-02-30`);
  expect(bad.priority).toBe('high');
  expect(bad.due_date ?? null).toBeNull();

  await compose(`Ship ${tag} @2028-02-29`);
  await expect.poll(async () => (await rows()).length).toBe(2);
  const good = (await rows()).find((r) => r.title === `Ship ${tag}`);
  expect(good?.due_date?.slice(0, 10)).toBe('2028-02-29');
});
