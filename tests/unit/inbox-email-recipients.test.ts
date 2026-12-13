/** Inbox: la línea Para / Cc de un correo. Direcciones inventadas. */
import { describe, expect, it } from 'vitest';
import { parseRecipients, recipientLabel, recipientLine } from '@/components/inbox/email-recipients';

describe('parseRecipients', () => {
  it('lee nombres, direcciones sueltas y comas dentro de comillas', () => {
    const list = parseRecipients('"Pérez, Ana" <ana@example.test>, bo@example.test, Carla Díaz <carla@example.test>');
    expect(list.map(recipientLabel)).toEqual(['Pérez, Ana', 'bo@example.test', 'Carla Díaz']);
    expect(list.map((r) => r.email)).toEqual(['ana@example.test', 'bo@example.test', 'carla@example.test']);
  });

  it('ignora lo vacío y lo que no es una dirección', () => {
    expect(parseRecipients('')).toEqual([]);
    expect(parseRecipients('undisclosed-recipients:;')).toEqual([]);
  });
});

describe('recipientLine', () => {
  it('no muestra nada con una sola persona y sin copia', () => {
    expect(recipientLine('ana@example.test', '')).toBeNull();
  });

  it('muestra Cc aunque haya un solo destinatario', () => {
    const line = recipientLine('ana@example.test', 'bo@example.test');
    expect(line?.to).toHaveLength(1);
    expect(line?.cc.map((r) => r.email)).toEqual(['bo@example.test']);
  });

  it('muestra Para cuando hay varios', () => {
    expect(recipientLine('ana@example.test, bo@example.test', '')?.to).toHaveLength(2);
    // La copia oculta de un correo mío también hace aparecer la línea.
    expect(recipientLine('ana@example.test', '', 'Bo <bo@example.test>')).toEqual({ to: [{ name: '', email: 'ana@example.test' }], cc: [], bcc: [{ name: 'Bo', email: 'bo@example.test' }] });
  });
});
