import { createClient } from '@libsql/client';
import { expect, test } from '@playwright/test';

const uid = () => Math.random().toString(36).slice(2, 8);

/**
 * Cada fila muestra cuánto espera el visitante cuando la última palabra es suya
 * (como Intercom), también sin políticas de SLA. Una conversación respondida no
 * lo muestra.
 */
test('chat: la bandeja muestra cuánto espera cada visitante', async ({ page, request }) => {
  const w = (await (await request.post('/api/chat/widgets', { data: { name: `Espera ${uid()}` } })).json()) as { id: string };
  const send = async (visitorId: string, body: string) => {
    const res = await request.post('/api/chat/messages', { data: { widgetId: w.id, visitorId, body, name: `Visita ${uid()}` } });
    expect(res.ok()).toBe(true);
    return ((await res.json()) as { message: { conversation_id: string } }).message.conversation_id;
  };
  const token = `espera${uid()}`;
  const waiting = await send(`v-${uid()}`, `Sigo sin acceso ${token}`);
  const answered = await send(`v-${uid()}`, `¿Tienen factura A? ${token}`);
  expect((await request.post(`/api/chat/conversations/${answered}/messages`, { data: { body: 'Sí' } })).ok()).toBe(true);

  // El mensaje del visitante, dos horas y cinco minutos atrás (relativo a ahora, no a una hora del día).
  const db = createClient({ url: `file:${process.env.E2E_DB_FILE}` });
  try {
    await db.execute({ sql: "UPDATE chat_messages SET created_at = ? WHERE conversation_id = ? AND sender_type = 'visitor'", args: [new Date(Date.now() - 125 * 60_000).toISOString(), waiting] });
  } finally {
    db.close();
  }

  // Buscar el token aísla las dos filas de lo que dejaron otros specs en la base compartida.
  await page.goto('/es/app/chat/inbox');
  // El conteo aparece cuando la bandeja hidrató y cargó: escribir antes perdía el texto.
  await expect(page.locator('.chat-inbox-count')).toBeVisible();
  const searched = page.waitForResponse((r) => r.url().includes('/api/chat/conversations?') && r.url().includes(`q=${token}`));
  await page.getByRole('searchbox').fill(token);
  await searched;
  const rowOf = (id: string) => page.locator(`a.chat-row[href$="/inbox/${id}"]`);
  await expect(rowOf(waiting).getByTestId('chat-row-waiting')).toHaveText(/\b2h\b/);
  await expect(rowOf(answered)).toBeVisible();
  await expect(rowOf(answered).getByTestId('chat-row-waiting')).toHaveCount(0);
});
