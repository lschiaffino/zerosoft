import { describe, expect, it } from 'vitest';
import { addPending, mentionsAccount, unreadMentionIds } from '@/lib/wa-mention-jump';

const ME = '5491100000001';

describe('mentionsAccount', () => {
  it('a mention of the account phone, in the text or saved', () => {
    expect(mentionsAccount({ body: `hola @${ME} cómo va` }, ME)).toBe(true);
    expect(mentionsAccount({ body: 'hola @Vos', mentions: [ME] }, ME)).toBe(true);
    // El teléfono de la cuenta con formato también vale.
    expect(mentionsAccount({ body: `@${ME}` }, '+54 9 11 0000-0001')).toBe(true);
  });

  it('a mention by lid that the server resolved to the account phone', () => {
    const lid = '123456789012345';
    expect(mentionsAccount({ body: `@${lid} mirá`, mentions: [`${lid}@lid`], mentionNames: { [lid]: { phone: ME } } }, ME)).toBe(true);
    expect(mentionsAccount({ body: `@${lid} mirá`, mentions: [`${lid}@lid`], mentionNames: { [lid]: { phone: '5491100000002' } } }, ME)).toBe(false);
  });

  it('a mention the server marked as the line itself, even without the phone', () => {
    const lid = '123456789012345';
    expect(mentionsAccount({ body: `@${lid} mirá`, mentionNames: { [lid]: { phone: '+54 9 11 •••• 0001', self: true } } }, '')).toBe(true);
  });

  it('someone else, no mention, or no usable account phone', () => {
    expect(mentionsAccount({ body: '@5491100000002 hola' }, ME)).toBe(false);
    expect(mentionsAccount({ body: 'sin menciones' }, ME)).toBe(false);
    expect(mentionsAccount({ body: `@${ME}` }, '')).toBe(false);
    // Teléfono enmascarado para quien tiene los teléfonos ocultos: no se compara.
    expect(mentionsAccount({ body: `@${ME}` }, '+54 9 11 •••• 0001')).toBe(false);
    expect(mentionsAccount({ body: '', mentions: [ME] }, ME)).toBe(false);
  });
});

describe('unreadMentionIds', () => {
  const list = [
    { id: 'a', m: true },
    { id: 'b', m: false },
    { id: 'c', m: true },
    { id: 'd', m: false },
    { id: 'e', m: true },
  ];
  it('from the unread separator on, in order', () => {
    expect(unreadMentionIds(list, 'b', (x) => x.m)).toEqual(['c', 'e']);
    expect(unreadMentionIds(list, 'c', (x) => x.m)).toEqual(['c', 'e']);
  });
  it('without a separator, or one that is not loaded, none', () => {
    expect(unreadMentionIds(list, null, (x) => x.m)).toEqual([]);
    expect(unreadMentionIds(list, 'zz', (x) => x.m)).toEqual([]);
  });
});

describe('addPending', () => {
  const order = ['a', 'b', 'c', 'd'];
  it('adds without repeating, in conversation order', () => {
    expect(addPending(['c'], ['a', 'd'], order)).toEqual(['a', 'c', 'd']);
    expect(addPending(['a'], ['a'], order)).toEqual(['a']);
  });
  it('keeps the same array when nothing is new', () => {
    const p = ['b'];
    expect(addPending(p, ['b'], order)).toBe(p);
  });
});
