import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import RichText from '@/components/groups/wa/RichText';
import { formatSelection } from '@/lib/wa-compose-format';

const html = (text: string) => renderToStaticMarkup(createElement(RichText, { text }));

// Como en WhatsApp: una cita es "> " (el signo y un espacio). ">50", ">=18" o ">:(" son texto.
describe('quotes need "> " (Lines and Inbox)', () => {
  it('"> " starts a quote', () => {
    expect(html('> lo que dijiste')).toContain('class="wa-bq"');
  });

  it('">" without a space is plain text', () => {
    for (const text of ['>50 personas confirmaron', '>=18 años', '>:( no llegó']) {
      const out = html(text);
      expect(out, text).not.toContain('wa-bq');
      expect(out, text).toContain(text.replace('>', '&gt;'));
    }
  });

  it('a lone ">" line inside a quote stays in the quote', () => {
    expect(html('> uno\n>\n> dos').match(/class="wa-bq"/g)).toHaveLength(3);
  });

  it('the composer quote button quotes ">50" instead of eating its ">"', () => {
    const text = '>50 personas';
    expect(formatSelection(text, 0, text.length, 'quote')?.insert).toBe('> >50 personas');
    expect(formatSelection('> hola', 0, 6, 'quote')?.insert).toBe('hola');
  });
});
