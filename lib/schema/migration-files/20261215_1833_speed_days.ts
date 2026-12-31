import type { Migration } from '../migrations';

/**
 * Velocidad (lib/speed/): una fila por día UTC con los histogramas de tiempos de cada métrica, en JSON. Cada
 * instancia suma lo suyo como mucho cada 15 minutos (compare-and-set sobre ver). Nada que identifique a nadie.
 *
 * Idempotente y tolera correr en paralelo: IF NOT EXISTS.
 */
export default {
  id: '20261215_1833_speed_days',
  up: async (c) => {
    await c.execute("CREATE TABLE IF NOT EXISTS speed_days (day INTEGER PRIMARY KEY, data TEXT NOT NULL DEFAULT '{}', ver INTEGER NOT NULL DEFAULT 0)");
  },
} satisfies Migration;
