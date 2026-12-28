import { expect, test, type APIResponse } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);

async function ok<T = Record<string, unknown>>(res: Promise<APIResponse>): Promise<T> {
  const r = await res;
  expect(r.ok(), `${r.url()} → ${r.status()} ${await r.text().catch(() => '')}`).toBe(true);
  return (await r.json().catch(() => ({}))) as T;
}

// Una respuesta guardada con pasos sangrados y "Hola  :)" llegaba al compositor
// con la sangría y los espacios aplastados, aunque solo faltara {{first_name}}.
test('respuesta guardada: se insertan sangrías y espacios tal cual, y solo se limpia el hueco vacío', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const w = await ok<{ id: string }>(request.post('/api/chat/widgets', { data: { name: `Espacios ${uid()}` } }));
  await ok(request.post('/api/chat/messages', { data: { widgetId: w.id, visitorId: `v-${uid()}`, body: 'No puedo entrar' } }));
  const { rows } = await ok<{ rows: Array<{ id: string }> }>(request.get(`/api/chat/conversations?widgetIds=${w.id}`));
  const shortcut = `pasos${uid()}`;
  const body = 'Hola {{first_name}}, probá así  :)\n1. Abrí Ajustes\n    a. Tocá Cuenta';
  await ok(request.post(`/api/chat/widgets/${w.id}/canned`, { data: { shortcut, title: 'Pasos', body } }));

  await page.goto(`/es/app/chat/inbox/${rows[0].id}`);
  const composer = page.getByRole('textbox', { name: 'Responder' });
  await composer.fill(`/${shortcut}`);
  await expect(page.getByRole('option', { name: /Pasos/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(composer).toHaveValue('Hola, probá así  :)\n1. Abrí Ajustes\n    a. Tocá Cuenta ');
  expect(errors, errors.join('\n')).toEqual([]);
});
