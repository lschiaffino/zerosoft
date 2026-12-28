import { describe, expect, it } from 'vitest';
import { CHAT_LINK_TEXT_MAX, chatLink, chatLinkDigits, chatLinkFileName } from '@/lib/wa-chat-link';

describe('chatLinkDigits', () => {
  it('keeps only the digits of an international number', () => {
    expect(chatLinkDigits('+1 (555) 010-0000')).toBe('15550100000');
    expect(chatLinkDigits('15550100000@s.whatsapp.net')).toBe('15550100000');
  });

  it('is empty for something that is not a phone number', () => {
    expect(chatLinkDigits('')).toBe('');
    expect(chatLinkDigits(null)).toBe('');
    expect(chatLinkDigits('12345')).toBe('');
    expect(chatLinkDigits('1234567890123456789')).toBe('');
    expect(chatLinkDigits('pending')).toBe('');
  });
});

describe('chatLink', () => {
  it('builds a wa.me link, with the message encoded when there is one', () => {
    expect(chatLink('+1 555 010 0000')).toBe('https://wa.me/15550100000');
    expect(chatLink('+1 555 010 0000', '   ')).toBe('https://wa.me/15550100000');
    expect(chatLink('15550100000', ' Hola, ¿precios & planes? ')).toBe(`https://wa.me/15550100000?text=${encodeURIComponent('Hola, ¿precios & planes?')}`);
  });

  it('cuts the message at the limit and has no link without a number', () => {
    const long = 'a'.repeat(CHAT_LINK_TEXT_MAX + 50);
    expect(chatLink('15550100000', long)).toBe(`https://wa.me/15550100000?text=${'a'.repeat(CHAT_LINK_TEXT_MAX)}`);
    expect(chatLink('', 'hola')).toBe('');
  });
});

describe('chatLinkFileName', () => {
  it('uses the line name without accents or symbols, or the last digits', () => {
    expect(chatLinkFileName('Ventas Señal #2', '15550100000')).toBe('whatsapp-qr-ventas-senal-2.png');
    expect(chatLinkFileName('', '15550100000')).toBe('whatsapp-qr-0000.png');
    expect(chatLinkFileName('***', '')).toBe('whatsapp-qr-chat.png');
  });
});
