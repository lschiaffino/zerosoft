import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-2013-wa-head-menu-parity',
  date: '2027-01-01',
  title: {
    en: 'The open chat menu matches WhatsApp Web in Lines and Inbox',
    es: 'El menú del chat abierto como en WhatsApp Web, en Lines e Inbox',
    pt: 'O menu da conversa aberta como no WhatsApp Web, no Lines e no Inbox',
  },
  items: [
    {
      product: 'groups',
      en: 'The ⋯ menu of the open chat now ends with Delete chat, like WhatsApp Web. It asks first, takes you back to the list and the notice has Undo, the same as Delete chat in the row menu.',
      es: 'El menú ⋯ del chat abierto ahora termina con Eliminar chat, como WhatsApp Web. Pregunta antes, te lleva a la lista y el aviso tiene Deshacer, igual que Eliminar chat en el menú de la fila.',
      pt: 'O menu ⋯ da conversa aberta agora termina com Apagar conversa, como no WhatsApp Web. Pergunta antes, leva você de volta à lista e o aviso tem Desfazer, igual a Apagar conversa no menu da linha.',
    },
    {
      product: 'inbox',
      en: 'The ⋯ menu of an open WhatsApp chat has Select messages, like WhatsApp Web and Lines: pick several messages to star, copy, forward or delete them at once.',
      es: 'El menú ⋯ de un chat de WhatsApp abierto tiene Seleccionar mensajes, como WhatsApp Web y Lines: elegí varios mensajes para destacarlos, copiarlos, reenviarlos o borrarlos de una vez.',
      pt: 'O menu ⋯ de uma conversa do WhatsApp aberta tem Selecionar mensagens, como no WhatsApp Web e no Lines: escolha várias mensagens para favoritar, copiar, encaminhar ou apagar de uma vez.',
    },
  ],
} satisfies ChangelogEntry;
