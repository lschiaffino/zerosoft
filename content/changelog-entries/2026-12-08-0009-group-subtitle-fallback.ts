import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-group-subtitle-fallback',
  date: '2026-12-08',
  title: {
    en: 'Lines and Inbox: a new group names who wrote below its name',
    es: 'Lines e Inbox: un grupo nuevo nombra a quienes escribieron debajo de su nombre',
    pt: 'Lines e Inbox: um grupo novo mostra quem escreveu abaixo do nome',
  },
  items: [
    {
      product: 'inbox',
      en: 'Below the name of a WhatsApp group that just arrived, before WhatsApp sends its member list, Inbox shows the people who wrote, the latest first, like Lines. It said "click here for contact info", which is for one to one chats. With nobody to name, both apps say "click here for group info", like WhatsApp Web, instead of "0 members".',
      es: 'Debajo del nombre de un grupo de WhatsApp que acaba de llegar, antes de que WhatsApp mande la lista de miembros, Inbox muestra a quienes escribieron, el último primero, como Lines. Decía "tocá acá para ver la info del contacto", que es de los chats 1 a 1. Sin nadie a quien nombrar, las dos apps dicen "tocá acá para ver la info del grupo", como WhatsApp Web, en lugar de "0 miembros".',
      pt: 'Abaixo do nome de um grupo do WhatsApp que acabou de chegar, antes de o WhatsApp mandar a lista de membros, o Inbox mostra quem escreveu, o último primeiro, como o Lines. Dizia "toque aqui para ver os dados do contato", que é das conversas individuais. Sem ninguém para nomear, os dois apps dizem "toque aqui para ver os dados do grupo", como o WhatsApp Web, no lugar de "0 membros".',
    },
  ],
} satisfies ChangelogEntry;
