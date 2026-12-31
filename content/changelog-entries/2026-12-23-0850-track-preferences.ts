import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-0850-track-preferences',
  date: '2026-12-23',
  title: {
    en: 'Track: personal preferences for assigning and starting issues',
    es: 'Track: preferencias personales para asignar y empezar issues',
    pt: 'Track: preferências pessoais para atribuir e começar issues',
  },
  items: [
    {
      product: 'track',
      en: 'Track settings have a new Preferences tab with four options that only affect you, as in Linear: assign new issues to me, assign issues to me when I move them to in progress, and, when you copy the git branch name of an issue, move it to in progress and assign it to you if nobody had it. It works when you copy the branch with ⌘⇧., from the issue menu or from the right-click menu. All four are off until you turn them on.',
      es: 'Los ajustes de Track tienen una pestaña nueva, Preferencias, con cuatro opciones que solo te afectan a vos, como en Linear: asignarme los issues nuevos, asignarme los issues que paso a en curso y, al copiar el nombre de la rama de git de un issue, pasarlo a en curso y asignártelo si no tenía a nadie. Funciona al copiar la rama con ⌘⇧., desde el menú del issue o desde el clic derecho. Las cuatro están apagadas hasta que las prendas.',
      pt: 'As configurações do Track têm uma aba nova, Preferências, com quatro opções que só afetam você, como no Linear: atribuir a mim os issues novos, atribuir a mim os issues que eu mover para em andamento e, ao copiar o nome do branch do git de um issue, movê-lo para em andamento e atribuí-lo a você se não tinha ninguém. Funciona ao copiar o branch com ⌘⇧., pelo menu do issue ou pelo clique direito. As quatro ficam desligadas até você ligar.',
    },
  ],
} satisfies ChangelogEntry;
