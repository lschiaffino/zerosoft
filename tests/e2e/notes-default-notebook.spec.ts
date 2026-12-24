import { expect, test } from '@playwright/test';

/**
 * Notes: libreta por defecto (Ajustes de Notes). Una nota nueva sin libreta
 * abierta y un recorte caen ahí; al borrar la libreta, lo nuevo queda sin libreta.
 */

const uid = () => Math.random().toString(36).slice(2, 8);

test('la libreta por defecto recibe las notas nuevas y los recortes', async ({ page, request }) => {
  // Dos páginas y cuatro rutas: con next dev (E2E_DEV) cada una compila la primera vez.
  test.slow();
  const res = await request.post('/api/notes/notebooks', { data: { name: `Inbox ${uid()}` } });
  expect(res.ok()).toBeTruthy();
  const nb = (await res.json()) as { id: string };
  try {
    await page.goto('/en/app/notes/settings');
    const select = page.getByTestId('notes-default-notebook');
    await expect(select).toBeEnabled();
    const saved = page.waitForResponse((r) => r.url().endsWith('/api/notes/prefs') && r.request().method() === 'PATCH');
    await select.selectOption(nb.id);
    expect((await saved).ok()).toBeTruthy();
    await expect(select).toHaveValue(nb.id);
    // Sigue elegida al volver.
    await page.reload();
    await expect(page.getByTestId('notes-default-notebook')).toHaveValue(nb.id);
    await expect(page.getByTestId('notes-default-notebook-status')).toBeEmpty();

    // Nota nueva desde "Todas las notas": va a la libreta por defecto.
    await page.goto('/en/app/notes');
    const created = page.waitForResponse((r) => r.url().endsWith('/api/notes') && r.request().method() === 'POST');
    await page.getByTestId('notes-new-note').click();
    const note = (await (await created).json()) as { notebook_id: string | null };
    expect(note.notebook_id).toBe(nb.id);

    // Recorte.
    const clip = await request.post('/api/notes/clip', { data: { url: 'https://example.com/default-notebook', title: 'Clip', selection: 'x', mode: 'selection' } });
    expect(clip.ok()).toBeTruthy();
    expect(((await clip.json()) as { notebook_id: string | null }).notebook_id).toBe(nb.id);

    // Borrar la libreta saca la preferencia.
    expect((await request.delete(`/api/notes/notebooks/${nb.id}`)).ok()).toBeTruthy();
    const prefs = (await (await request.get('/api/notes/prefs')).json()) as { defaultNotebookId: string | null };
    expect(prefs.defaultNotebookId).toBeNull();
  } finally {
    await request.patch('/api/notes/prefs', { data: { defaultNotebookId: null } });
  }
});
