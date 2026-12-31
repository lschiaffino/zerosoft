import { describe, expect, it } from 'vitest';
import { copyableImageUrl } from '@/components/groups/wa/copy-image';
import { orderMessageMenu } from '@/components/groups/wa/message-menu-order';

describe('Copiar foto en el menú del mensaje (Lines e Inbox)', () => {
  it('solo con una URL que el navegador puede bajar', () => {
    expect(copyableImageUrl('/api/inbox/media/abc')).toBe(true);
    expect(copyableImageUrl('https://files.example/foto.jpg')).toBe(true);
    expect(copyableImageUrl('blob:http://localhost/123')).toBe(true);
    expect(copyableImageUrl('data:image/png;base64,AAAA')).toBe(true);
    // Lo que todavía no es un archivo: el id del proveedor, vacío, o un data: que no es imagen.
    expect(copyableImageUrl('evo:img-123')).toBe(false);
    expect(copyableImageUrl('')).toBe(false);
    expect(copyableImageUrl(null)).toBe(false);
    expect(copyableImageUrl(undefined)).toBe(false);
    expect(copyableImageUrl('data:text/html,hola')).toBe(false);
  });

  it('va justo después de Copiar, en la primera sección', () => {
    const out = orderMessageMenu([{ key: 'edit' }, { key: 'copyImage' }, { key: 'download' }, { key: 'copy' }, { key: 'select' }]);
    expect(out.map((i) => i.key)).toEqual(['download', 'copy', 'copyImage', 'edit', 'select']);
    expect(out.find((i) => i.key === 'copyImage')).not.toHaveProperty('divider', true);
  });
});
