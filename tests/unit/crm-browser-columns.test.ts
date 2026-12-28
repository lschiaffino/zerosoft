/**
 * CRM: columnas elegidas en este navegador, copiadas en una cookie para que el
 * server dibuje la tabla ya con ellas (lib/crm-views-shared.ts). Se prueba la
 * ida y vuelta y que lo que no tiene forma de columnas o anchos se descarta.
 */
import { describe, expect, it } from 'vitest';
import { NO_BROWSER_COLUMNS, parseBrowserColumns, serializeBrowserColumns } from '@/lib/crm-views-shared';

describe('columnas del navegador en la cookie', () => {
  it('ida y vuelta: orden, primera fija y anchos', () => {
    const v = { order: ['name', 'email', 'custom:plan'], freeze: false, widths: 'email:240,custom:plan:180' };
    expect(parseBrowserColumns(serializeBrowserColumns(v))).toEqual(v);
  });

  it('anchos automáticos (Restablecer) quedan como vacío, distinto de no elegido', () => {
    expect(parseBrowserColumns(serializeBrowserColumns({ order: ['name'], freeze: true, widths: '' }))).toEqual({
      order: ['name'],
      freeze: true,
      widths: '',
    });
    expect(parseBrowserColumns(serializeBrowserColumns({ order: null, freeze: null, widths: null }))).toEqual(NO_BROWSER_COLUMNS);
  });

  it('sin cookie o con basura: nada elegido', () => {
    for (const raw of [null, undefined, '', 'nope', '[1,2]', 'null', '{"c":5,"f":"x","w":[]}']) {
      expect(parseBrowserColumns(raw)).toEqual(NO_BROWSER_COLUMNS);
    }
  });

  it('descarta ids y anchos sin forma y acota los anchos', () => {
    const got = parseBrowserColumns(JSON.stringify({ c: 'name,<script>,email,email', w: 'email:9999,bad,phone:abc,name:10' }));
    expect(got.order).toEqual(['name', 'email']);
    expect(got.widths).toBe('email:800,name:64');
  });
});
