import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-2230-wa-archive-no-reference',
  date: '2026-12-31',
  title: {
    en: 'No more false "Archiving isn\'t syncing" warning',
    es: 'Ya no aparece el falso aviso de "El archivado no se sincroniza"',
    pt: 'Chega do falso aviso de "O arquivamento não está sincronizando"',
  },
  items: [
    {
      product: 'inbox',
      en: 'Archiving a chat with no messages (or a group with no message WhatsApp can point to) has nothing to sync on your phone. We no longer retry it or count it as a sync failure, so the warning stopped showing up right after linking again.',
      es: 'Archivar un chat sin mensajes (o un grupo sin un mensaje que WhatsApp pueda ubicar) no tiene nada que sincronizar en tu teléfono. Ya no lo reintentamos ni lo contamos como una falla, así que el aviso dejó de aparecer al rato de volver a vincular.',
      pt: 'Arquivar uma conversa sem mensagens (ou um grupo sem uma mensagem que o WhatsApp consiga localizar) não tem nada para sincronizar no celular. Não tentamos de novo nem contamos como falha, então o aviso parou de aparecer logo depois de vincular de novo.',
    },
    {
      product: 'groups',
      en: 'The same in Lines, and failures from before linking a number again no longer raise the warning.',
      es: 'Lo mismo en Lines, y las fallas de antes de volver a vincular un número ya no levantan el aviso.',
      pt: 'O mesmo no Lines, e as falhas de antes de vincular um número de novo não levantam mais o aviso.',
    },
  ],
} satisfies ChangelogEntry;
