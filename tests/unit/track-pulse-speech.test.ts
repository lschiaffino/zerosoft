import { describe, expect, it } from 'vitest';
import { speakableMarkdown } from '@/lib/track-pulse-speech';

describe('Track: Updates en voz alta', () => {
  it('saca marcas, código, imágenes y URLs; cada línea es una frase', () => {
    const md = [
      '## Shipped the **beta**',
      '',
      '- Fixed _login_ on [mobile](https://x.dev/a)',
      '- [x] Moved `api` to v2',
      '1. Next: billing',
      '> [!warning] Vendor is late',
      '',
      '```mermaid',
      'graph TD; A-->B',
      '```',
      '![shot](https://x.dev/i.png)',
      'See https://x.dev/long/link for more',
      '---',
      '<b>Done!</b>',
    ].join('\n');
    expect(speakableMarkdown(md)).toBe('Shipped the beta. Fixed login on mobile. Moved api to v2. Next: billing. Vendor is late. See for more. Done!');
  });

  it('vacío o solo código queda vacío', () => {
    expect(speakableMarkdown('')).toBe('');
    expect(speakableMarkdown('```\nconst a = 1\n```')).toBe('');
    expect(speakableMarkdown('---\n\n|---|---|')).toBe('');
  });

  it('corta los textos largos en una frase o en una palabra', () => {
    const long = Array.from({ length: 50 }, (_, i) => `Sentence number ${i} is here`).join('\n');
    const out = speakableMarkdown(long, 200);
    expect(out.length).toBeLessThanOrEqual(200);
    expect(out.endsWith('.')).toBe(true);
    const words = speakableMarkdown('word '.repeat(100), 50);
    expect(words.length).toBeLessThanOrEqual(51);
    expect(words.endsWith('…')).toBe(true);
  });
});
