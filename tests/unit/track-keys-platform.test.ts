import { describe, expect, it } from 'vitest';
import { isMacPlatform, platformKeyHint } from '@/lib/track-keys';

describe('Track: atajos en la forma de cada sistema', () => {
  it('en Mac quedan como están', () => {
    expect(platformKeyHint('⌘⇧M', true)).toBe('⌘⇧M');
    expect(platformKeyHint('⌘⌫', true)).toBe('⌘⌫');
  });

  it('en Windows y Linux, Ctrl, Shift y Backspace separados por +', () => {
    expect(platformKeyHint('⌘⇧M', false)).toBe('Ctrl+Shift+M');
    expect(platformKeyHint('⇧P', false)).toBe('Shift+P');
    expect(platformKeyHint('⌘.', false)).toBe('Ctrl+.');
    expect(platformKeyHint('⌘⇧,', false)).toBe('Ctrl+Shift+,');
    expect(platformKeyHint('⌘⌫', false)).toBe('Ctrl+Backspace');
  });

  it('una tecla sola no cambia', () => {
    expect(platformKeyHint('S', false)).toBe('S');
    expect(platformKeyHint('', false)).toBe('');
  });

  it('reconoce Mac, iPhone y iPad', () => {
    expect(isMacPlatform({ platform: 'MacIntel' })).toBe(true);
    expect(isMacPlatform({ platform: 'iPhone' })).toBe(true);
    expect(isMacPlatform({ platform: 'Win32' })).toBe(false);
    expect(isMacPlatform({ platform: 'Linux x86_64' })).toBe(false);
    expect(isMacPlatform({ platform: '', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' })).toBe(true);
  });
});
