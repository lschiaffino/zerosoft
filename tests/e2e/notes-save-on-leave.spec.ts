import { expect, test } from '@playwright/test';

/**
 * Notes: lo tipeado justo antes de cerrar la pestaña (o de irse a otro sitio)
 * llega al servidor. El autoguardado tiene un debounce de 600 ms y el último
 * guardado sale en el pagehide (lib/notes-unload-save.ts).
 */

const para = (content: string) => ({ id: crypto.randomUUID(), type: 'paragraph', content });

for (const leave of ['close', 'navigate'] as const) {
  test(`Notes: lo último tipeado se guarda al salir de la página (${leave})`, async ({ context, request }) => {
    const created = await request.post('/api/notes', { data: { title: '', content: [para('')] } });
    expect(created.ok()).toBeTruthy();
    const { id } = (await created.json()) as { id: string };

    const page = await context.newPage();
    await page.goto(`/en/app/notes?note=${id}`, { waitUntil: 'networkidle' });
    const title = page.getByRole('textbox', { name: 'Page title' });
    await expect(title).toBeVisible();
    await title.click();
    const text = `Leave ${leave} ${Math.random().toString(36).slice(2, 8)}`;
    await page.keyboard.type(text);
    await expect(title).toHaveText(text);

    // Dentro del debounce: sin el guardado al salir, el PATCH no salía nunca.
    if (leave === 'close') await page.close({ runBeforeUnload: true });
    else await page.goto('about:blank');

    await expect
      .poll(async () => {
        const res = await request.get(`/api/notes/${id}`);
        return res.ok() ? ((await res.json()) as { title: string }).title : null;
      })
      .toBe(text);
  });
}
