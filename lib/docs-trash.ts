/**
 * Papelera de Docs: buscar por título y actuar sobre varias páginas a la vez.
 * Lógica pura (sin React) para poder probarla.
 */

/** Minúsculas y sin tildes: "Año" encuentra "ano" y al revés. */
export function foldTitle(s: string): string {
  return s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase().trim();
}

/** Las páginas cuyo título contiene todas las palabras buscadas, en el orden en que venían. */
export function filterTrash<T extends { title: string | null }>(pages: T[], query: string, untitled = ''): T[] {
  const words = foldTitle(query).split(/\s+/).filter(Boolean);
  if (!words.length) return pages;
  return pages.filter((p) => {
    const title = foldTitle(p.title || untitled);
    return words.every((w) => title.includes(w));
  });
}

/**
 * Corre `fn` sobre cada id, de a `limit` a la vez, y devuelve los que fallaron.
 * Un error o un `false` cuenta como fallo. No corta en el primero: el resto sigue.
 */
export async function runEach(ids: string[], fn: (id: string) => Promise<boolean>, limit = 3): Promise<string[]> {
  const failed: string[] = [];
  let next = 0;
  const worker = async () => {
    while (next < ids.length) {
      const id = ids[next++];
      let ok = false;
      try {
        ok = await fn(id);
      } catch {
        ok = false;
      }
      if (!ok) failed.push(id);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, ids.length)) }, worker));
  return ids.filter((id) => failed.includes(id));
}
