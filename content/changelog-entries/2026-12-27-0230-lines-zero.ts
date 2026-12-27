import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-0230-lines-zero',
  date: '2026-12-27',
  title: {
    en: 'Lines: get to zero, like in Inbox',
    es: 'Lines: llegar a cero, como en Inbox',
    pt: 'Lines: zerar a caixa, como no Inbox',
  },
  items: [
    {
      product: 'groups',
      en: 'When you select chats, a new button archives every chat in the list with no activity in more than a day, a week or a month, or all of them, and says how many first. It keeps the line, folder and filters you picked, pinned chats stay, and Undo brings them all back. The same Get to zero Inbox has, from Superhuman.',
      es: 'Al elegir chats, un botón nuevo archiva todos los chats de la lista sin actividad hace más de un día, una semana o un mes, o todos, y antes dice cuántos. Respeta la línea, la carpeta y los filtros que elegiste, los fijados quedan y Deshacer los trae de vuelta. El mismo Llegar a cero que tiene Inbox, el de Superhuman.',
      pt: 'Ao selecionar conversas, um botão novo arquiva todas as conversas da lista sem atividade há mais de um dia, uma semana ou um mês, ou todas, e antes diz quantas. Respeita a linha, a pasta e os filtros escolhidos, as fixadas ficam e Desfazer traz todas de volta. O mesmo Zerar a caixa que o Inbox tem, o do Superhuman.',
    },
  ],
} satisfies ChangelogEntry;
