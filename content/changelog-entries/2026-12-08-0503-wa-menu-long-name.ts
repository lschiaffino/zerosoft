import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-wa-menu-long-name',
  date: '2026-12-08',
  title: {
    en: 'Lines and Inbox: message menus keep their width with long names',
    es: 'Lines e Inbox: los menús de un mensaje no se ensanchan con nombres largos',
    pt: 'Lines e Inbox: os menus de uma mensagem não se alargam com nomes longos',
  },
  items: [
    {
      product: 'groups',
      en: 'In a group, "Message" plus the name of someone with a very long name made the message menu as wide as the name. Menus now stop at 300 px, like WhatsApp, and the text ends in "…"; the whole name shows when you hover the option.',
      es: 'En un grupo, "Mensaje a" más el nombre de alguien con un nombre muy largo ensanchaba el menú del mensaje tanto como el nombre. Ahora los menús llegan hasta 300 px, como en WhatsApp, y el texto termina en "…"; el nombre entero se ve al pasar el mouse por la opción.',
      pt: 'Em um grupo, "Mensagem para" mais o nome de alguém com um nome muito longo alargava o menu da mensagem tanto quanto o nome. Agora os menus vão até 300 px, como no WhatsApp, e o texto termina em "…"; o nome inteiro aparece ao passar o mouse pela opção.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox: the message menu keeps its width and long names end in "…".',
      es: 'Lo mismo en Inbox: el menú del mensaje mantiene su ancho y los nombres largos terminan en "…".',
      pt: 'O mesmo no Inbox: o menu da mensagem mantém a largura e os nomes longos terminam em "…".',
    },
  ],
} satisfies ChangelogEntry;
