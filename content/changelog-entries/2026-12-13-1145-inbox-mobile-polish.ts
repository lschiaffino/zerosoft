import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-1145-inbox-mobile-polish',
  date: '2026-12-13',
  title: {
    en: 'Inbox: emails at their own height, and a tidier phone view',
    es: 'Inbox: correos con su propio alto y el teléfono más prolijo',
    pt: 'Inbox: e-mails com a própria altura e o celular mais arrumado',
  },
  items: [
    {
      product: 'inbox',
      en: 'An email with formatting now takes the height of its content, with no empty space below it and no scroll inside. On the phone, the line under the thread title (Gmail or Outlook and the address) has the full width and no longer ends in "Gmail…", and the tools of New message fit in one row: underline, strikethrough and quote are under More formatting.',
      es: 'Un correo con formato ahora toma el alto de su contenido, sin espacio vacío abajo ni scroll adentro. En el teléfono, el renglón debajo del título del hilo (Gmail u Outlook y la dirección) usa todo el ancho y ya no queda en "Gmail…", y las herramientas de Mensaje nuevo entran en una fila: subrayado, tachado y cita están en Más formato.',
      pt: 'Um e-mail com formatação agora toma a altura do conteúdo, sem espaço vazio embaixo nem rolagem por dentro. No celular, a linha embaixo do título da conversa (Gmail ou Outlook e o endereço) usa toda a largura e não fica mais em "Gmail…", e as ferramentas de Nova mensagem cabem em uma linha: sublinhado, tachado e citação ficam em Mais formatação.',
    },
  ],
} satisfies ChangelogEntry;
