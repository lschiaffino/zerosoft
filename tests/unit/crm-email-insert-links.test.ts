import { describe, expect, it } from 'vitest';
import { markdownLink, noteMarkdownToText, sanitizeNoteMarkdown } from '@/lib/crm-note-format';
import { emailMarkdownToText, markdownToEmailHtml } from '@/lib/crm-email';

/** Insertar un link de agenda o un documento en el cuerpo de un email: el link de markdown que se arma. */
describe('link insertado en un email', () => {
  it('el texto se lee tal cual, aunque traiga corchetes o asteriscos', () => {
    const link = markdownLink('Demo [30 min] *nueva*', 'https://zerosoft.test/en/book/ana/demo');
    expect(link).toBe('[Demo \\[30 min\\] \\*nueva\\*](https://zerosoft.test/en/book/ana/demo)');
    expect(sanitizeNoteMarkdown(link, 2000)).toBe(link);
    expect(noteMarkdownToText(link)).toBe('Demo [30 min] *nueva*');
    // En el texto plano del email el destino no se pierde.
    expect(emailMarkdownToText(link)).toBe('Demo [30 min] *nueva* (https://zerosoft.test/en/book/ana/demo)');
  });

  it('sale en el HTML del email como un link con ese texto', () => {
    const html = markdownToEmailHtml(`Hola.\n\n${markdownLink('Propuesta 2027', 'https://zerosoft.test/en/view/abc123')}`, { token: null, tracking: false, base: 'https://zerosoft.test' });
    expect(html).toMatch(/<a [^>]*href="https:\/\/zerosoft\.test\/en\/view\/abc123"[^>]*>Propuesta 2027<\/a>/);
  });

  it('sin texto queda la dirección; lo que no es http(s) no se vuelve link', () => {
    expect(markdownLink('  ', 'https://zerosoft.test/x')).toBe('<https://zerosoft.test/x>');
    expect(markdownLink('Clic', 'javascript:alert(1)')).toBe('Clic');
    expect(markdownLink('Clic', 'https://zerosoft.test/a b')).toBe('Clic');
    expect(markdownLink('Varias\n lineas', 'https://zerosoft.test/x')).toBe('[Varias lineas](https://zerosoft.test/x)');
  });
});
