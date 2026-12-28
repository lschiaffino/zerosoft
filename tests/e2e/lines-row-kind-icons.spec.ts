import { expect, test } from '@playwright/test';
import { ownWorkspace } from './helpers/own-workspace';

/**
 * Lines › lista de chats: el último mensaje sin texto muestra el ícono de su tipo, como WhatsApp Web e Inbox
 * (foto, documento, sticker, ubicación, contacto, encuesta). Una encuesta que llega de WhatsApp muestra su pregunta;
 * antes la fila quedaba vacía. Cuenta propia, proveedor falso, nombres y números inventados.
 */

test.describe.configure({ timeout: 300_000 });

ownWorkspace('lines-row-kind');

const uid = () => Math.random().toString(36).slice(2, 8);

test('Lines: la fila muestra el ícono del tipo del último mensaje y la pregunta de una encuesta', async ({ page }) => {
  const created = await page.request.post('/api/groups/numbers', { data: { provider: 'fake', name: `Linea ${uid()}` } });
  expect(created.ok(), await created.text()).toBe(true);
  const { id } = (await created.json()) as { id: string };
  await page.request.post(`/api/groups/numbers/${id}/connect`, { data: { action: 'connect' } });
  await expect.poll(async () => ((await (await page.request.get(`/api/groups/numbers/${id}/connect`)).json()) as { status: string }).status, { timeout: 30_000 }).toBe('connected');
  const { webhookUrl } = (await (await page.request.get(`/api/groups/numbers/${id}`)).json()) as { webhookUrl: string };

  const tag = uid();
  const base = Date.now() % 1_000_000;
  const now = Date.now();
  const cases = [
    { kind: 'poll', extra: { poll: { question: `Pregunta ${tag}`, options: ['Uno', 'Dos'], multi: false } } },
    { kind: 'location', extra: { location: { lat: -34.6, lng: -58.4 } } },
    { kind: 'contact', extra: { contacts: [{ name: 'Persona Ficticia', phones: ['15550004001'] }] } },
    { kind: 'document', extra: { media: { url: '', type: 'application/pdf', name: `informe-${tag}.pdf`, info: { kind: 'document' } } } },
    { kind: 'sticker', extra: { media: { url: '', type: 'image/webp', name: '', info: { kind: 'sticker' } } } },
  ];
  const events = cases.map((c, i) => {
    const phone = `1555${String(base + i).padStart(7, '0')}`;
    const msgId = `rk-${tag}-${i}`;
    const extra = 'media' in c.extra ? { media: { ...c.extra.media, fetchRef: { providerMessageId: msgId, chatId: `${phone}@s.whatsapp.net`, fromMe: false } } } : c.extra;
    return { type: 'message', chatId: `${phone}@s.whatsapp.net`, isGroup: false, chatName: `Tipo ${c.kind} ${tag}`, fromMe: false, senderPhone: phone, senderName: `Tipo ${c.kind} ${tag}`, providerMessageId: msgId, body: '', timestamp: new Date(now - (10 - i) * 1000).toISOString(), ...extra };
  });
  const res = await page.request.post(new URL(webhookUrl).pathname, { data: { events } });
  expect(res.ok(), await res.text()).toBe(true);

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 820 });
    await page.goto('/en/app/lines/inbox', { waitUntil: 'networkidle' });
    for (const c of cases) {
      const row = page.getByTestId('chat-row').filter({ hasText: `Tipo ${c.kind} ${tag}` });
      await expect(row.getByTestId('row-kind')).toHaveAttribute('data-kind', c.kind, { timeout: 30_000 });
      await expect(row.getByTestId('row-kind').locator('svg')).toBeVisible();
    }
    // La encuesta muestra su pregunta (sin la marca 📊, que ya es el ícono) y el documento su nombre.
    await expect(page.getByTestId('chat-row').filter({ hasText: `Tipo poll ${tag}` }).getByTestId('row-kind')).toContainText(`Pregunta ${tag}`);
    await expect(page.getByTestId('chat-row').filter({ hasText: `Tipo poll ${tag}` }).getByTestId('row-kind')).not.toContainText('📊');
    await expect(page.getByTestId('chat-row').filter({ hasText: `Tipo document ${tag}` }).getByTestId('row-kind')).toContainText(`informe-${tag}.pdf`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  }
});
