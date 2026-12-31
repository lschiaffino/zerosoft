import { describe, expect, it } from 'vitest';
import { linkify } from '@/components/groups/wa/format';

/**
 * Un nombre de archivo con "@" ("logo@2x.png", el de las imágenes para pantallas retina) no es un mail: era un link
 * mailto:logo@2x.png. WhatsApp no lo marca porque ".png" no es un dominio.
 */
describe('un nombre de archivo con @ no es un mail', () => {
  it.each(['logo@2x.png', 'icon@3x.webp', 'Foto@2x.JPG', 'banner@2x.jpeg', 'menu@v2.pdf', 'clip@1080p.mp4', 'data@2025.csv', 'deck@final.pptx', 'nota@v3.docx'])('%s', (name) => {
    const text = `te paso ${name}, avisame`;
    const parts = linkify(text);
    expect(parts.some((p) => p.href)).toBe(false);
    expect(parts.map((p) => p.text).join('')).toBe(text);
  });

  it('los mails siguen siendo mails', () => {
    for (const mail of ['ana@example.com', 'ventas@example.com.ar', 'hola@studio.photo', 'equipo@example.app', 'a.b+c@mail.example.io']) {
      expect(linkify(`escribime a ${mail}`).find((p) => p.href)).toEqual({ text: mail, href: `mailto:${mail}` });
    }
  });

  it('un archivo y un mail en el mismo mensaje: solo el mail es link', () => {
    const parts = linkify('subí logo@2x.png y mandalo a ana@example.com');
    expect(parts.filter((p) => p.href)).toEqual([{ text: 'ana@example.com', href: 'mailto:ana@example.com' }]);
  });

  it('el archivo en un link sigue entero en el link', () => {
    expect(linkify('https://example.com/img/logo@2x.png').find((p) => p.href)?.href).toBe('https://example.com/img/logo@2x.png');
  });
});
