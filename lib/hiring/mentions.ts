/**
 * @menciones en las notas de un candidato. Se escribe `@Nombre Apellido` (o
 * `@Nombre` si es el único con ese nombre entre quienes se pueden mencionar).
 * Solo se puede mencionar a quien ya ve la postulación: el aviso lleva datos
 * del candidato.
 */
export interface Mentionable {
  userId: string;
  name: string;
}

function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Ids de las personas mencionadas en `text`, sin repetir y en el orden de `people`.
 * En cada @ gana el nombre más largo que coincide: "@Ana López" es de Ana López,
 * no también de alguien que se llama "Ana".
 */
export function findMentions(text: string, people: Mentionable[]): string[] {
  if (!text.includes('@')) return [];
  const firstNames = new Map<string, number>();
  for (const p of people) {
    const first = p.name.trim().split(/\s+/)[0]?.toLowerCase();
    if (first) firstNames.set(first, (firstNames.get(first) ?? 0) + 1);
  }
  const labels: Array<{ userId: string; re: RegExp; length: number }> = [];
  for (const p of people) {
    const name = p.name.trim();
    const first = name.split(/\s+/)[0] ?? '';
    const own = [name];
    if (first && first !== name && firstNames.get(first.toLowerCase()) === 1) own.push(first);
    for (const l of own) {
      if (l) labels.push({ userId: p.userId, re: new RegExp(`^@${esc(l)}(?![\\p{L}\\p{N}_])`, 'iu'), length: l.length });
    }
  }
  labels.sort((a, b) => b.length - a.length);
  const hit = new Set<string>();
  for (let i = text.indexOf('@'); i !== -1; i = text.indexOf('@', i + 1)) {
    if (i > 0 && /[\p{L}\p{N}_]$/u.test(text.slice(0, i))) continue;
    const rest = text.slice(i);
    const m = labels.find((l) => l.re.test(rest));
    if (m) hit.add(m.userId);
  }
  return people.map((p) => p.userId).filter((id, k, all) => hit.has(id) && all.indexOf(id) === k);
}
