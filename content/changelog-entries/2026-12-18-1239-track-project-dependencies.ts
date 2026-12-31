import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-1239-track-project-dependencies',
  date: '2026-12-18',
  title: {
    en: 'Track: dependencies between projects',
    es: 'Track: dependencias entre projects',
    pt: 'Track: dependências entre projects',
  },
  items: [
    {
      product: 'track',
      en: 'A project can be blocked by other projects of the workspace, as in Linear. The Overview of a project has a Dependencies section with the projects it is blocked by and the ones it blocks, added from a search and removed with one click. When the dates do not fit, because the blocking project ends after the blocked one starts, the dependency is marked. The roadmap draws each dependency as a line from the end of one bar to the start of the other, red when the dates do not fit, and it follows the bar while you drag it. Loops are refused, and adding or removing a dependency shows in the history of both projects.',
      es: 'Un project puede estar bloqueado por otros projects del workspace, como en Linear. El Overview del project tiene una sección Dependencias con los projects que lo bloquean y los que bloquea, que se suman desde un buscador y se quitan con un clic. Cuando las fechas no cierran, porque el project que bloquea termina después de que empieza el bloqueado, la dependencia queda marcada. El roadmap dibuja cada dependencia como una línea del final de una barra al inicio de la otra, en rojo cuando las fechas no cierran, y la línea sigue a la barra mientras la arrastrás. No se aceptan círculos, y sumar o quitar una dependencia queda en el historial de los dos projects.',
      pt: 'Um project pode estar bloqueado por outros projects do workspace, como no Linear. O Overview do project tem uma seção Dependências com os projects que o bloqueiam e os que ele bloqueia, adicionados por uma busca e removidos com um clique. Quando as datas não batem, porque o project que bloqueia termina depois que o bloqueado começa, a dependência fica marcada. O roadmap desenha cada dependência como uma linha do fim de uma barra ao início da outra, em vermelho quando as datas não batem, e a linha acompanha a barra enquanto você a arrasta. Ciclos são recusados, e adicionar ou remover uma dependência fica no histórico dos dois projects.',
    },
  ],
} satisfies ChangelogEntry;
