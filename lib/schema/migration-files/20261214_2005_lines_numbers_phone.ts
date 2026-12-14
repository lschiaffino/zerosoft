import type { Migration } from '../migrations';

/**
 * Lines: buscar las líneas por teléfono en todos los workspaces, para saber si un
 * número ya está conectado en otra línea (lib/groups-line-twins.ts). La bandeja lo
 * pregunta por cada línea caída en cada consulta de la lista. Idempotente.
 */
export default {
  id: '20261214_2005_lines_numbers_phone',
  up: async (c) => {
    await c.execute('CREATE INDEX IF NOT EXISTS idx_groups_numbers_phone ON groups_numbers(phone, status)');
  },
} satisfies Migration;
