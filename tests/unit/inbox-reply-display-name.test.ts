/**
 * Inbox, a quién va la respuesta (lib/inbox/reply-recipients.ts): una dirección que solo aparece en el nombre que se
 * muestra ("Ana (ana@viejo.test)" <ana@nuevo.test>, o el "via" de un servicio) no es un destinatario. Antes,
 * responder a todos la sumaba a Para o Cc. Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { addressList, replyRecipients } from '@/lib/inbox/reply-recipients';

const ME = 'yo@example.test';

describe('direcciones en el nombre que se muestra', () => {
  it('entre comillas: solo cuenta la que va entre < >', () => {
    expect(addressList('"Ana (ana@viejo.test)" <ana@nuevo.test>')).toEqual(['ana@nuevo.test']);
    expect(addressList('"bruno@example.test" <bruno@example.test>')).toEqual(['bruno@example.test']);
  });

  it('en un comentario entre paréntesis o sin comillas antes de < >', () => {
    expect(addressList('Ana (ana@viejo.test) <ana@nuevo.test>')).toEqual(['ana@nuevo.test']);
    expect(addressList('ana@viejo.test via Servicio <avisos@servicio.test>')).toEqual(['avisos@servicio.test']);
  });

  it('una coma dentro de las comillas no parte la dirección', () => {
    expect(addressList('"Pérez, Ana (ana@viejo.test)" <ana@nuevo.test>, carla@example.test')).toEqual(['ana@nuevo.test', 'carla@example.test']);
  });

  it('sigue leyendo direcciones sueltas y mezcladas', () => {
    expect(addressList('a@example.test, Bo <b@example.test>, "C" <c@example.test>; d@example.test')).toEqual([
      'a@example.test',
      'b@example.test',
      'c@example.test',
      'd@example.test',
    ]);
    expect(addressList('')).toEqual([]);
  });

  it('responder a todos no suma a quien solo estaba en un nombre', () => {
    const last = {
      fromMe: false,
      senderHandle: 'ana@nuevo.test',
      emailTo: `"Yo (${ME})" <${ME}>, "Bruno (bruno@viejo.test)" <bruno@example.test>`,
      emailCc: '"Carla, equipo (carla@viejo.test)" <carla@example.test>',
    };
    expect(replyRecipients(last, ME, true)).toEqual({ to: ['ana@nuevo.test', 'bruno@example.test'], cc: ['carla@example.test'] });
  });
});
