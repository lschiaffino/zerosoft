/** Toques por SMS, LinkedIn y correo postal: canales, resultados y duración por canal, y el alta por la API. */
import { describe, expect, it } from 'vitest';
import { CALL_CHANNELS, channelHasDuration, channelIcon, channelOutcomes, DEFAULT_CALL_OUTCOMES, DEFAULT_WHATSAPP_OUTCOMES } from '@/lib/crm-calls';
import { activityCreateSchema } from '@/lib/crm-schema';
import { createActivity, createContact } from '@/lib/crm';
import { workspaceWithMember } from './access-helpers';

describe('canales de un toque', () => {
  it('cada canal tiene sus resultados, su ícono y solo la llamada tiene duración', () => {
    expect(CALL_CHANNELS).toEqual(['', 'whatsapp', 'sms', 'linkedin', 'postal']);
    expect(channelOutcomes('')).toEqual(DEFAULT_CALL_OUTCOMES);
    expect(channelOutcomes('whatsapp')).toEqual(DEFAULT_WHATSAPP_OUTCOMES);
    expect(channelOutcomes('sms')).toEqual(['replied', 'delivered']);
    expect(channelOutcomes('linkedin')).toEqual(['replied', 'read_no_reply', 'delivered']);
    expect(channelOutcomes('postal')).toEqual([]);
    expect(channelHasDuration('')).toBe(true);
    expect(channelHasDuration('browser')).toBe(true);
    expect(channelHasDuration('sms')).toBe(false);
    expect(channelHasDuration('postal')).toBe(false);
    expect(channelIcon('')).toBe('phone');
    expect(channelIcon('linkedin')).toBe('message');
    expect(channelIcon('postal')).toBe('mail');
  });

  it('la API acepta los canales nuevos y rechaza otros', () => {
    for (const channel of ['sms', 'linkedin', 'postal']) {
      expect(activityCreateSchema.safeParse({ type: 'call', subject: 'x', channel }).success).toBe(true);
    }
    expect(activityCreateSchema.safeParse({ type: 'call', subject: 'x', channel: 'fax' }).success).toBe(false);
  });

  it('se guardan como llamadas con su canal; en otro tipo el canal no queda', async () => {
    const w = await workspaceWithMember('log-channels');
    const c = await createContact(w.owner.id, { firstName: 'Lia', email: 'lia@channels.test' });
    const letter = await createActivity(w.owner.id, { type: 'call', subject: 'Letter', channel: 'postal', contactId: c.id });
    expect(letter.channel).toBe('postal');
    const note = await createActivity(w.owner.id, { type: 'note', body: 'x', channel: 'sms', contactId: c.id });
    expect(note.channel).toBe('');
  });
});
