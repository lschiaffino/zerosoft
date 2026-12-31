import { describe, expect, it } from 'vitest';
import { clip, ghIssueTaskTitle, LIMITS, tail, titleFromPrompt } from '@/lib/crew/types';

/** Un par sustituto suelto (media letra de un emoji) que el navegador muestra como "�". */
const loneHalf = (s: string) => /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(s);

describe('Crew: recortar sin partir un emoji', () => {
  it('clip no deja medio emoji al final', () => {
    const text = 'a'.repeat(9) + '🚀' + 'b';
    const out = clip(text, 10);
    expect(loneHalf(out)).toBe(false);
    expect(out).toBe('a'.repeat(9));
    expect(clip('a'.repeat(8) + '🚀' + 'b', 10)).toBe('a'.repeat(8) + '🚀');
    expect(clip('🚀', 10)).toBe('🚀');
  });

  it('el título que sale del pedido no termina en medio emoji', () => {
    const title = titleFromPrompt(`${'x'.repeat(79)}🎉 y algo más`);
    expect(loneHalf(title)).toBe(false);
    expect(title.length).toBeLessThanOrEqual(80);
  });

  it('el título de un issue de GitHub largo con emojis tampoco', () => {
    const title = ghIssueTaskTitle({ number: 7, title: '🐛'.repeat(100) });
    expect(loneHalf(title)).toBe(false);
    expect(title.length).toBeLessThanOrEqual(LIMITS.title);
  });

  it('tail no empieza con medio emoji', () => {
    const out = tail('a🚀' + 'b'.repeat(9), 10);
    expect(loneHalf(out)).toBe(false);
    expect(out).toBe('b'.repeat(9));
    expect(tail('🚀' + 'b'.repeat(8), 10)).toBe('🚀' + 'b'.repeat(8));
  });
});
