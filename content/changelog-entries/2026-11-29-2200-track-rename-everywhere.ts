import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-track-rename-everywhere',
  date: '2026-11-29',
  title: {
    en: 'Track: R renames on the issue page and in sub-issue rows too',
    es: 'Track: R renombra también en la página del issue y en los sub-issues',
    pt: 'Track: R renomeia também na página do issue e nos sub-issues',
  },
  items: [
    {
      product: 'track',
      en: 'R now does the same everywhere: on an open issue it puts you in the title with the text selected, and over a sub-issue row it turns that title into a field in place (Enter saves, Esc discards, ⌘Z undoes). With reduced motion, a new issue in a list is marked with a plain highlight instead of a box around each cell.',
      es: 'R ahora hace lo mismo en todos lados: en un issue abierto te lleva al título con el texto elegido, y sobre la fila de un sub-issue vuelve ese título un campo ahí mismo (Enter guarda, Esc descarta, ⌘Z deshace). Con movimiento reducido, el issue nuevo de una lista se marca con un fondo en vez de un recuadro por celda.',
      pt: 'R agora faz o mesmo em todo lugar: num issue aberto leva você ao título com o texto selecionado, e sobre a linha de um sub-issue transforma esse título em um campo ali mesmo (Enter salva, Esc descarta, ⌘Z desfaz). Com movimento reduzido, o issue novo de uma lista é marcado com um fundo em vez de um contorno em cada célula.',
    },
  ],
} satisfies ChangelogEntry;
