import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-2033-track-cmdk-recently-deleted',
  date: '2026-12-26',
  title: {
    en: 'Track: open Recently deleted from ⌘K',
    es: 'Track: abrí Borrados hace poco desde ⌘K',
    pt: 'Track: abra Excluídos recentemente pelo ⌘K',
  },
  items: [
    {
      product: 'track',
      en: 'On a team page or on one of its issues, ⌘K now has "Recently deleted in" followed by the team name. It also comes up when you type trash or restore. It only shows for teams you can see.',
      es: 'En la página de un team o de uno de sus issues, ⌘K ahora tiene "Borrados hace poco en" con el nombre del team. También aparece si escribís papelera o restaurar. Solo se muestra para los teams que podés ver.',
      pt: 'Na página de um team ou de um dos seus issues, o ⌘K agora tem "Excluídos recentemente em" com o nome do team. Também aparece se você digitar lixeira ou restaurar. Só é mostrado para os teams que você pode ver.',
    },
  ],
} satisfies ChangelogEntry;
