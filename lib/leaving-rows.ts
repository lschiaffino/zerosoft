/**
 * Chats que una acción acaba de sacar de una lista (archivar, hecho, posponer…), en Inbox y en Lines.
 *
 * La fila sale al instante, pero una relectura de la lista que salió antes de que el servidor confirmara la acción
 * todavía la trae: si se pusiera, el chat volvería a aparecer y a desaparecer con la relectura siguiente (archivando
 * rápido con E, "va y vuelve", y el cursor salta). Mientras tanto se filtra: hasta que llega una relectura pedida después
 * de la confirmación. Si la acción falla o se deshace, se suelta antes de releer. Por las dudas, nunca más de MAX_MS.
 */
export class LeavingRows {
  static readonly MAX_MS = 30_000;
  private rows = new Map<string, { key: string; settled: number | null; at: number }>();

  /** Salieron de la lista `key` (la que está en pantalla). */
  mark(ids: readonly string[], key: string, now = Date.now()): void {
    for (const id of ids) this.rows.set(id, { key, settled: null, at: now });
  }

  /** El servidor contestó la acción: si salió bien, desde ahora una relectura nueva ya los refleja; si no, se sueltan. */
  settle(ids: readonly string[], ok: boolean, now = Date.now()): void {
    for (const id of ids) {
      const e = this.rows.get(id);
      if (!e) continue;
      if (ok) e.settled = now;
      else this.rows.delete(id);
    }
  }

  /** Deshacer (o volver a mostrarlos por otro motivo): dejan de filtrarse. */
  forget(ids: readonly string[]): void {
    for (const id of ids) this.rows.delete(id);
  }

  /**
   * Una relectura de `key` pedida en `startedAt` llegó: qué ids sacar de lo que trajo. Los que esa lectura ya refleja
   * (se pidió después de confirmada la acción) se olvidan.
   */
  hiddenFor(key: string, startedAt: number): Set<string> {
    const out = new Set<string>();
    for (const [id, e] of this.rows) {
      if (e.key !== key) continue;
      if ((e.settled !== null && e.settled <= startedAt) || startedAt - e.at > LeavingRows.MAX_MS) this.rows.delete(id);
      else out.add(id);
    }
    return out;
  }
}
