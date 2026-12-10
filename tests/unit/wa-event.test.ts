import { describe, expect, it } from 'vitest';
import { cleanEvent, eventFrom, eventIcs, eventPlace, eventWhen, protoSeconds, safeJoinLink } from '@/lib/wa-event';
import { evolutionMessageEvents } from '@/lib/groups-provider-bridge';
import { messageMeta } from '@/lib/inbox/wa-meta';
import { inboundMeta } from '@/lib/groups';
import { quoteKind, quoteName } from '@/lib/wa-quote';

// 2027-03-15 13:00 UTC y 14:30 UTC, en segundos.
const START = 1_805_115_600;
const END = START + 90 * 60;

/** Un eventMessage como lo serializa Evolution (los int64 a veces llegan como { low, high }). */
const eventMessage = (over: Record<string, unknown> = {}) => ({
  name: 'Reunión de equipo',
  description: 'Traer las notas.\nY el informe.',
  startTime: { low: START, high: 0, unsigned: false },
  endTime: String(END),
  location: { degreesLatitude: -34.6, degreesLongitude: -58.38, name: 'Oficina', address: 'Calle Inventada 123' },
  joinLink: 'https://call.whatsapp.com/video/AbC123',
  extraGuestsAllowed: false,
  isCanceled: false,
  ...over,
});

const upsert = (message: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
  key: { remoteJid: '120363000000000001@g.us', fromMe: false, id: 'EVT1', participant: '15550001002@s.whatsapp.net' },
  pushName: 'Beto Prueba',
  messageTimestamp: START - 3600,
  message,
  ...over,
});

describe('eventos de WhatsApp (lib/wa-event.ts)', () => {
  it('lee los int64 de cada servidor', () => {
    expect(protoSeconds(12)).toBe(12);
    expect(protoSeconds('34')).toBe(34);
    expect(protoSeconds({ low: 5, high: 1 })).toBe(5 + 2 ** 32);
    expect(protoSeconds({ low: -1, high: 0 })).toBe(2 ** 32 - 1);
    expect(protoSeconds(null)).toBe(0);
  });

  it('arma el evento desde el eventMessage', () => {
    expect(eventFrom(eventMessage())).toEqual({
      name: 'Reunión de equipo',
      description: 'Traer las notas.\nY el informe.',
      start: new Date(START * 1000).toISOString(),
      end: new Date(END * 1000).toISOString(),
      location: { name: 'Oficina', address: 'Calle Inventada 123', lat: -34.6, lng: -58.38 },
      joinLink: 'https://call.whatsapp.com/video/AbC123',
    });
  });

  it('sin nombre o sin inicio no es un evento', () => {
    expect(eventFrom(eventMessage({ name: '  ' }))).toBeNull();
    expect(eventFrom(eventMessage({ startTime: 0 }))).toBeNull();
    expect(eventFrom(eventMessage({ startTime: 'x' }))).toBeNull();
  });

  it('deja afuera lo que no sirve: un fin antes del inicio, el punto 0,0, un link que no es de WhatsApp', () => {
    const ev = eventFrom(eventMessage({ endTime: START - 60, location: { degreesLatitude: 0, degreesLongitude: 0, name: 'Casa' }, joinLink: 'https://example.com/x' }));
    expect(ev?.end).toBeUndefined();
    expect(ev?.location).toEqual({ name: 'Casa' });
    expect(ev?.joinLink).toBeUndefined();
    expect(safeJoinLink('javascript:alert(1)')).toBeUndefined();
    expect(safeJoinLink('https://call.whatsapp.com/voice/Zz9')).toBe('https://call.whatsapp.com/voice/Zz9');
  });

  it('acepta milisegundos y marca el cancelado', () => {
    const ev = eventFrom(eventMessage({ startTime: START * 1000, endTime: undefined, isCanceled: true }));
    expect(ev?.start).toBe(new Date(START * 1000).toISOString());
    expect(ev?.canceled).toBe(true);
  });

  it('cleanEvent revisa un evento ya armado (el proveedor falso, el historial)', () => {
    const ev = eventFrom(eventMessage())!;
    expect(cleanEvent(ev)).toEqual(ev);
    expect(cleanEvent({ name: 'x', start: 'mañana' })).toBeNull();
    expect(cleanEvent({ ...ev, joinLink: 'https://evil.example/' })?.joinLink).toBeUndefined();
    expect(cleanEvent('x')).toBeNull();
  });

  it('cuándo y dónde, en una línea', () => {
    const ev = eventFrom(eventMessage())!;
    const when = eventWhen(ev, 'en-US', 'UTC');
    expect(when).toContain('1:00');
    expect(when).toContain('2:30');
    expect(when.split('–')).toHaveLength(2);
    expect(eventWhen({ start: ev.start }, 'en-US', 'UTC')).not.toContain('–');
    expect(eventPlace(ev)).toBe('Oficina, Calle Inventada 123');
    expect(eventPlace({})).toBe('');
  });

  it('el .ics tiene el evento, con el texto escapado y líneas de hasta 75 octetos', () => {
    const ev = eventFrom(eventMessage({ name: 'Cena; brindis, y más 🎉 '.repeat(4) }))!;
    const ics = eventIcs(ev, 'm1@zerosoft.ai');
    expect(ics).toContain('BEGIN:VEVENT');
    expect(ics).toContain('UID:m1@zerosoft.ai');
    expect(ics).toContain('DTSTART:20270315T130000Z');
    expect(ics).toContain('DTEND:20270315T143000Z');
    expect(ics).toContain('Cena\\; brindis\\, y más');
    expect(ics).toContain('DESCRIPTION:Traer las notas.\\nY el informe.');
    expect(ics).toContain('LOCATION:Oficina\\, Calle Inventada 123');
    for (const line of ics.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    // Sin fin: una hora.
    expect(eventIcs({ name: 'x', start: ev.start }, 'u')).toContain('DTEND:20270315T140000Z');
  });

  it('el puente de Evolution lo trae como mensaje con el nombre de texto', () => {
    const [ev] = evolutionMessageEvents(upsert({ eventMessage: eventMessage(), messageContextInfo: { messageSecret: 'AAAA' } }));
    expect(ev).toMatchObject({ type: 'message', providerMessageId: 'EVT1', body: 'Reunión de equipo', isGroup: true });
    expect(ev.type === 'message' && ev.waEvent?.location?.name).toBe('Oficina');
  });

  it('un eventMessage roto no deja un mensaje vacío', () => {
    expect(evolutionMessageEvents(upsert({ eventMessage: { name: '' } }))).toEqual([]);
  });

  it('se guarda en el meta en Lines y en Inbox, con su tipo para la lista', () => {
    const [ev] = evolutionMessageEvents(upsert({ eventMessage: eventMessage() }));
    if (ev.type !== 'message') throw new Error('no es mensaje');
    expect(inboundMeta(ev)?.waEvent).toEqual(ev.waEvent);
    const inbox = messageMeta(ev);
    expect(inbox.kind).toBe('event');
    expect(JSON.parse(inbox.meta).waEvent).toEqual(ev.waEvent);
  });

  it('la cita dice que es un evento y lo nombra', () => {
    expect(quoteKind({ waEvent: { name: 'Cena' } })).toBe('event');
    expect(quoteName({ waEvent: { name: ' Cena ' } })).toBe('Cena');
  });
});
