/**
 * Lines: en un mensaje largo, la lista muestra el tramo donde está lo buscado. Antes buscaba la primera palabra tal
 * cual, y "credito" (que el índice encuentra en "crédito") dejaba el fragmento en el principio, sin lo encontrado.
 * Textos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats } from '@/lib/groups';
import { excerptAround } from '@/lib/lines-search-hits';
import { makeUser } from './helpers';

const filler = (n: number) => 'palabras de relleno '.repeat(n);

describe('excerptAround', () => {
  it('a short message stays whole', () => {
    expect(excerptAround('hola, te paso la factura', 'factura')).toBe('hola, te paso la factura');
  });

  it('a hit near the start keeps the start', () => {
    const body = `La factura ${filler(20)}`;
    expect(excerptAround(body, 'factura')).toBe(body.slice(0, 160));
  });

  it('finds the hit without accents, either way', () => {
    const body = `${filler(10)}el crédito aprobado ${filler(10)}`;
    expect(excerptAround(body, 'credito')).toMatch(/^….*crédito aprobado/);
    const back = `${filler(10)}el credito aprobado ${filler(10)}`;
    expect(excerptAround(back, 'Crédito')).toMatch(/^….*credito aprobado/);
  });

  it('punctuation in the query and a later word count', () => {
    const body = `${filler(10)}la factura de marzo ${filler(10)}`;
    expect(excerptAround(body, '¿factura?')).toContain('factura de marzo');
    expect(excerptAround(body, 'zzz marzo')).toContain('factura de marzo');
  });

  it('the earliest word start wins over a later one and over the middle of a word', () => {
    const body = `${filler(6)}prefactura ${filler(6)}factura uno ${filler(10)}`;
    const out = excerptAround(body, 'factura');
    expect(out).toContain('factura uno');
    expect(out.indexOf('factura uno')).toBeGreaterThanOrEqual(30);
  });

  it('only inside a word (the LIKE search finds those): still shows it', () => {
    const body = `${filler(10)}la prefactura ${filler(10)}`;
    expect(excerptAround(body, 'factura')).toContain('prefactura');
  });

  it('no hit: the start, as before', () => {
    const body = filler(20);
    expect(excerptAround(body, 'nada')).toBe(body.slice(0, 160));
  });

  it('never cuts an emoji in half', () => {
    const body = `${'🙂'.repeat(100)} factura ${filler(10)}`;
    const out = excerptAround(body, 'factura');
    expect(out).toContain('factura');
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(out)).toBe(false);
    const start = excerptAround(`a${'🙂'.repeat(100)}`, 'a');
    expect(/[\uD800-\uDBFF]$/.test(start)).toBe(false);
  });
});

describe('listChats with a search', () => {
  beforeEach(() => {
    vi.stubEnv('GROUPS_FAKE', '1');
    vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
    resetFakeProvider();
  });
  afterEach(() => vi.unstubAllEnvs());

  it('the row and its hits show the accented word searched without accents', async () => {
    const u = await makeUser('lines-excerpt');
    const n = await createNumber(u.id, u.id, { provider: 'fake' });
    await connectNumber(u.id, n.id);
    const number = (await getNumberRowById(n.id))!;
    const tag = Date.now().toString(36);
    const word = `crédito${tag}`;
    const chatId = '5491100007201@s.whatsapp.net';
    const ev = (body: string, min: number) => ({
      type: 'message' as const,
      chatId,
      isGroup: false,
      fromMe: false,
      senderPhone: '5491100007201',
      senderName: 'Lucía Prueba',
      providerMessageId: `ex-${tag}-${min}`,
      body,
      timestamp: new Date(Date.UTC(2026, 11, 28, 10, min)).toISOString(),
    });
    await ingestEvents(number, [ev(`${filler(8)}el ${word} viejo ${filler(4)}`, 1), ev(`${filler(8)}el ${word} nuevo ${filler(4)}`, 2)]);
    const { rows } = await listChats(u.id, u.id, { q: `credito${tag}`, limit: 50 });
    expect(rows).toHaveLength(1);
    expect(rows[0].match).toContain(`${word} nuevo`);
    expect(rows[0].matches?.map((m) => m.text).find((t) => t.includes(`${word} viejo`))).toBeTruthy();
  });
});
