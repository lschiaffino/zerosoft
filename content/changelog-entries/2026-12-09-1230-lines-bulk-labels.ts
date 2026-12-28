import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-09-1230-lines-bulk-labels',
  date: '2026-12-09',
  title: {
    en: 'Lines: add or remove a label on many chats at once',
    es: 'Lines: agregá o quitá una etiqueta en muchos chats a la vez',
    pt: 'Lines: adicione ou remova uma etiqueta em várias conversas de uma vez',
  },
  items: [
    {
      product: 'groups',
      en: 'Select chats in the inbox and the bar at the top now has Add label and Remove label. Pick a label and it is applied to every selected chat (up to 200), keeping the other labels each chat already has. Chats that already have the label are left as they are, and a chat with 20 labels is counted as not updated. Each change shows up in the chat history like a change made one by one.',
      es: 'Elegí chats en la bandeja y la barra de arriba ahora tiene Agregar etiqueta y Quitar etiqueta. Elegís una etiqueta y se aplica a todos los chats seleccionados (hasta 200), sin tocar las otras etiquetas que ya tenga cada chat. Los chats que ya tienen la etiqueta quedan como están, y un chat con 20 etiquetas cuenta como no actualizado. Cada cambio queda en el historial del chat, igual que uno hecho de a uno.',
      pt: 'Selecione conversas na caixa e a barra no topo agora tem Adicionar etiqueta e Remover etiqueta. Escolha uma etiqueta e ela é aplicada a todas as conversas selecionadas (até 200), sem mexer nas outras etiquetas que cada conversa já tem. As conversas que já têm a etiqueta ficam como estão, e uma conversa com 20 etiquetas conta como não atualizada. Cada mudança aparece no histórico da conversa, como uma feita uma a uma.',
    },
  ],
} satisfies ChangelogEntry;
