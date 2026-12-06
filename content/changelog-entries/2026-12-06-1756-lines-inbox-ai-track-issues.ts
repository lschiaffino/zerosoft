import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-1756-lines-inbox-ai-track-issues',
  date: '2026-12-06',
  title: {
    en: 'Lines and Inbox: follow-ups from the AI tab as Track issues',
    es: 'Lines e Inbox: seguimientos de la pestaña IA como issues de Track',
    pt: 'Lines e Inbox: acompanhamentos da aba IA como issues do Track',
  },
  items: [
    {
      product: 'groups',
      en: 'The follow-ups the AI tab of a chat proposes can now be created as Track issues, besides tasks and tickets. Pick Track issue, choose the team, edit the title and the notes and press Create: the issue gets the notes and a link back to the chat, and the tab links to it. Nothing is created until you press Create, and the last team you used is picked next time.',
      es: 'Los seguimientos que propone la pestaña IA de un chat ahora se pueden crear como issues de Track, además de tareas y tickets. Elegí Issue de Track, el team, editá el título y las notas y tocá Crear: el issue lleva las notas y un link al chat, y la pestaña enlaza al issue. No se crea nada hasta que tocás Crear, y la próxima vez arranca en el último team que usaste.',
      pt: 'Os acompanhamentos que a aba IA de uma conversa propõe agora podem ser criados como issues do Track, além de tarefas e tickets. Escolha Issue do Track, o time, edite o título e as notas e toque em Criar: o issue leva as notas e um link para a conversa, e a aba leva ao issue. Nada é criado até você tocar em Criar, e na próxima vez começa no último time usado.',
    },
    {
      product: 'inbox',
      en: 'The same in the AI tab of an Inbox chat: each proposed follow-up goes to CRM › Tasks or to a Track team as an issue. Without the CRM you can still create them as issues.',
      es: 'Lo mismo en la pestaña IA de un chat de Inbox: cada seguimiento propuesto va a CRM › Tareas o a un team de Track como issue. Sin el CRM igual podés crearlos como issues.',
      pt: 'O mesmo na aba IA de uma conversa do Inbox: cada acompanhamento proposto vai para CRM › Tarefas ou para um time do Track como issue. Sem o CRM, ainda dá para criá-los como issues.',
    },
  ],
} satisfies ChangelogEntry;
