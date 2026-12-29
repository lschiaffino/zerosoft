/**
 * Crew: buscar tareas por texto (la lista y ⌘K). Sin imports de servidor: lo usan la página, el servidor y los tests.
 *
 * Cada palabra tiene que estar en alguna parte de la tarea, en cualquier orden: título, repo, rama, el pedido y el
 * último seguimiento. Sin distinguir mayúsculas ni acentos ("migracion" encuentra "Migración"), como la búsqueda de
 * Track. "#123" es el número del PR o del issue de GitHub de la tarea, exacto: no encuentra el #1234.
 */
import { searchTerms } from '../track-search-text';

export interface SearchableTask {
  title: string;
  repo: string;
  branch: string;
  prompt: string;
  currentPrompt: string;
  prNumber: number | null;
  ghIssue: number | null;
}

/**
 * Sin acentos y en minúscula. De una sola pasada nativa (no letra por letra como foldSearchText, que guarda las
 * posiciones para resaltar): acá no se resalta nada y los pedidos pueden ser largos, en hasta 200 tareas por búsqueda.
 */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();

/** Las palabras de lo buscado, ya plegadas. Vacío si no hay nada que buscar. */
export function taskQuery(raw: string): string[] {
  return searchTerms(raw).map(fold);
}

/** Dónde coincidió: el título primero (así se ordena ⌘K), después el resto. null si alguna palabra no está. */
export function taskMatch(task: SearchableTask, terms: readonly string[]): 'title' | 'other' | null {
  if (!terms.length) return 'other';
  const title = fold(task.title);
  const rest = fold([task.repo, task.branch, task.prompt, task.currentPrompt === task.prompt ? '' : task.currentPrompt].join('\n'));
  let inTitle = true;
  for (const term of terms) {
    const num = /^#(\d+)$/.exec(term);
    if (num) {
      const n = Number(num[1]);
      if (task.prNumber !== n && task.ghIssue !== n) return null;
      continue;
    }
    if (title.includes(term)) continue;
    if (!rest.includes(term)) return null;
    inTitle = false;
  }
  return inTitle ? 'title' : 'other';
}

/** Si la tarea coincide con lo buscado (vacío: todas). */
export function taskMatches(task: SearchableTask, raw: string): boolean {
  return taskMatch(task, taskQuery(raw)) !== null;
}
