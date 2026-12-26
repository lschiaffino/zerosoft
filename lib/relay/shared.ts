/**
 * Relay: constantes que comparten el servidor y las pantallas. Sin imports: lo carga el navegador.
 */
export const RELAY_LOG_DAYS = 7;
export const RELAY_LOG_LIMIT = 50;
export const RELAY_DIRECTIONS = ['all', 'out', 'in'] as const;
export type RelayDirection = (typeof RELAY_DIRECTIONS)[number];
