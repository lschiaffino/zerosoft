import { describe, expect, it } from 'vitest';
import { createSnoozeOption } from '@/lib/chat-snooze';
import { makeUser } from './helpers';

describe('Chat: opción de posponer con emoji al final', () => {
  it('la etiqueta recortada a 60 no termina en medio emoji', async () => {
    const owner = await makeUser('snemoji');
    const opt = await createSnoozeOption(owner.id, { label: 'a'.repeat(58) + '⏰😴', minutes: 30 });
    expect(opt.label).toBe('a'.repeat(58) + '⏰');
    const opt2 = await createSnoozeOption(owner.id, { label: 'b'.repeat(59) + '😴', minutes: 45 });
    expect(opt2.label).toBe('b'.repeat(59));
  });
});
