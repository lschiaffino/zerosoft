/**
 * ¿La base rechazó una escritura porque está en solo lectura? Turso responde BLOCKED ("SQL write operations
 * are forbidden") cuando el plan se pasa de filas escritas; SQLite local, SQLITE_READONLY. Sirve para que lo
 * que escribe al armar una página (migraciones, "última actividad") no la tire: las lecturas siguen andando.
 */
export function isWriteBlocked(err: unknown): boolean {
  const e = err as { code?: unknown; cause?: { code?: unknown } } | null | undefined;
  if (e?.code === 'BLOCKED' || e?.cause?.code === 'BLOCKED') return true;
  return /SQL write operations are forbidden|SQLITE_READONLY/i.test(String(err));
}
