import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1815-wa-archive-notice',
  date: '2026-12-28',
  title: {
    en: 'Inbox and Lines: a notice when archiving stops syncing with WhatsApp',
    es: 'Inbox y Lines: un aviso cuando el archivado deja de sincronizarse con WhatsApp',
    pt: 'Inbox e Lines: um aviso quando o arquivamento para de sincronizar com o WhatsApp',
  },
  items: [
    {
      product: 'inbox',
      en: 'When archiving stops syncing with WhatsApp, a one-line notice now shows above the chat list, with a button to link the number again. Before, it was only in Settings. You can close it for the rest of the session.',
      es: 'Cuando el archivado deja de sincronizarse con WhatsApp, ahora aparece un aviso de un renglón arriba de la lista de chats, con un botón para volver a vincular el número. Antes estaba solo en Ajustes. Lo podés cerrar por el resto de la sesión.',
      pt: 'Quando o arquivamento para de sincronizar com o WhatsApp, agora aparece um aviso de uma linha acima da lista de chats, com um botão para vincular o número de novo. Antes ficava só nos Ajustes. Você pode fechá-lo pelo resto da sessão.',
    },
    {
      product: 'inbox',
      en: 'Chats you archived on your phone before they reached the app no longer show up unarchived. The archive is kept and applied when the chat arrives, also when WhatsApp sent it with an anonymous id that the app matches to the phone number later.',
      es: 'Los chats que archivaste en el teléfono antes de que llegaran a la app ya no aparecen sin archivar. El archivado queda guardado y se aplica cuando llega el chat, también cuando WhatsApp lo mandó con un id anónimo que la app relaciona con el número después.',
      pt: 'Os chats que você arquivou no celular antes de chegarem ao app não aparecem mais desarquivados. O arquivamento fica guardado e é aplicado quando o chat chega, também quando o WhatsApp o mandou com um id anônimo que o app relaciona com o número depois.',
    },
    {
      product: 'groups',
      en: 'The same notice and fix in Lines. In Settings › Numbers, lines on a provider that does not sync archiving with WhatsApp now say so.',
      es: 'El mismo aviso y el mismo arreglo en Lines. En Ajustes › Números, las líneas con un proveedor que no sincroniza el archivado con WhatsApp ahora lo dicen.',
      pt: 'O mesmo aviso e a mesma correção no Lines. Em Ajustes › Números, as linhas com um provedor que não sincroniza o arquivamento com o WhatsApp agora dizem isso.',
    },
  ],
} satisfies ChangelogEntry;
