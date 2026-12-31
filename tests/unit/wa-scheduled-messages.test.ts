import { describe, expect, it } from 'vitest';
import { parseEvolutionWebhook } from '@/lib/groups-provider-bridge';

/**
 * Mensajes programados de WhatsApp: llegan antes, cifrados (conditionalRevealMessage), y a la hora programada Baileys
 * 7.2.4+ manda el mismo id con el contenido real y la hora programada en messageTimestamp. Datos sintéticos.
 */
const key = { remoteJid: '5491100000000@s.whatsapp.net', fromMe: false, id: 'SCHED00000000000001' };

function upsert(message: Record<string, unknown>, messageTimestamp: number, messageType: string) {
  return { event: 'messages.upsert', data: { key, pushName: 'Persona', message, messageType, messageTimestamp } };
}

describe('mensajes programados de WhatsApp', () => {
  it('la copia cifrada que llega antes no se guarda', () => {
    const early = upsert(
      { conditionalRevealMessage: { encPayload: 'AAAA', encIv: 'BBBB', conditionalRevealMessageType: 'SCHEDULED_MESSAGE', revealKeyId: 'k1' } },
      1767200000,
      'conditionalRevealMessage',
    );
    expect(parseEvolutionWebhook(early)).toEqual([]);
  });

  it('la que llega a la hora programada entra como un mensaje normal, con esa hora', () => {
    const at = 1767225600; // 2026-01-01T00:00:00Z
    const events = parseEvolutionWebhook(upsert({ conversation: 'Feliz año' }, at, 'conversation'));
    expect(events).toHaveLength(1);
    const ev = events[0];
    expect(ev.type).toBe('message');
    if (ev.type !== 'message') return;
    expect(ev.providerMessageId).toBe(key.id);
    expect(ev.body).toBe('Feliz año');
    expect(ev.timestamp).toBe(new Date(at * 1000).toISOString());
  });

  it('una foto programada también entra con su pie', () => {
    const events = parseEvolutionWebhook(
      upsert({ imageMessage: { mimetype: 'image/jpeg', caption: 'para mañana', fileLength: 1000 } }, 1767225600, 'imageMessage'),
    );
    expect(events).toHaveLength(1);
    const ev = events[0];
    if (ev.type !== 'message') throw new Error('no es un mensaje');
    expect(ev.body).toBe('para mañana');
    expect(ev.media?.type).toBe('image/jpeg');
  });
});
