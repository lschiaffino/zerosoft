import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1907-wa-edit-history',
  date: '2026-12-28',
  title: {
    en: 'Inbox and Lines: see what an edited message said before',
    es: 'Inbox y Lines: mirá qué decía un mensaje antes de editarlo',
    pt: 'Inbox e Lines: veja o que uma mensagem editada dizia antes',
  },
  items: [
    {
      product: 'inbox',
      en: 'When a WhatsApp message is edited, on the phone or from Inbox, the text it had before is kept, like the text of a deleted message. Tap "Edited" under the message to see the current text and every previous version with its time, newest first. On a phone it opens as a sheet from the bottom. Messages edited before this change only show "Edited", since their earlier text was not stored. Previous versions are visible to the same people who can see the message, and search keeps looking only at the current text.',
      es: 'Cuando se edita un mensaje de WhatsApp, desde el teléfono o desde Inbox, se guarda el texto que tenía antes, igual que el de un mensaje borrado. Tocá "Editado" debajo del mensaje para ver el texto de ahora y cada versión anterior con su hora, de la más nueva a la más vieja. En el teléfono se abre como una hoja desde abajo. Los mensajes editados antes de este cambio solo dicen "Editado", porque su texto anterior no se guardó. Las versiones anteriores las ve la misma gente que ve el mensaje, y la búsqueda sigue mirando solo el texto de ahora.',
      pt: 'Quando uma mensagem do WhatsApp é editada, no celular ou pelo Inbox, o texto que ela tinha antes fica guardado, como o de uma mensagem apagada. Toque em "Editada" embaixo da mensagem para ver o texto atual e cada versão anterior com o horário, da mais nova para a mais antiga. No celular abre como uma folha de baixo para cima. Mensagens editadas antes desta mudança só mostram "Editada", porque o texto anterior não foi guardado. As versões anteriores ficam visíveis para as mesmas pessoas que veem a mensagem, e a busca continua olhando só o texto atual.',
    },
    {
      product: 'groups',
      en: 'Lines keeps every previous version of an edited message too, from WhatsApp or from an edit made in Lines, and shows them the same way when you tap "Edited". Chats imported from Periskope bring the text a message had before its last edit.',
      es: 'Lines también guarda cada versión anterior de un mensaje editado, desde WhatsApp o desde una edición hecha en Lines, y las muestra igual al tocar "Editado". Los chats importados de Periskope traen el texto que tenía un mensaje antes de su última edición.',
      pt: 'O Lines também guarda cada versão anterior de uma mensagem editada, do WhatsApp ou de uma edição feita no Lines, e mostra do mesmo jeito ao tocar em "Editada". Os chats importados do Periskope trazem o texto que a mensagem tinha antes da última edição.',
    },
  ],
} satisfies ChangelogEntry;
