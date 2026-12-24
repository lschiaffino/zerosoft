import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-2218-inbox-edit-no-draft',
  date: '2026-12-21',
  title: {
    en: 'Inbox: editing a WhatsApp message no longer leaves a draft',
    es: 'Inbox: editar un mensaje de WhatsApp ya no deja un borrador',
    pt: 'Inbox: editar uma mensagem do WhatsApp não deixa mais um rascunho',
  },
  items: [
    {
      product: 'inbox',
      en: 'When you edited one of your WhatsApp messages and then saved it or pressed Esc, the chat row in the list showed the message as a draft until you reloaded. Now the row shows your last message, as in WhatsApp. The save button while editing also has the same check icon as in Lines.',
      es: 'Si editabas uno de tus mensajes de WhatsApp y después lo guardabas o apretabas Esc, la fila del chat en la lista mostraba el mensaje como borrador hasta recargar. Ahora la fila muestra tu último mensaje, como en WhatsApp. El botón para guardar la edición también tiene el mismo ícono de tilde que en Lines.',
      pt: 'Se você editava uma das suas mensagens do WhatsApp e depois salvava ou apertava Esc, a linha da conversa na lista mostrava a mensagem como rascunho até recarregar. Agora a linha mostra sua última mensagem, como no WhatsApp. O botão para salvar a edição também tem o mesmo ícone de visto que no Lines.',
    },
  ],
} satisfies ChangelogEntry;
