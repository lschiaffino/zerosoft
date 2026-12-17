import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-0311-chat-viewers',
  date: '2026-12-17',
  title: {
    en: 'Lines and Inbox: see when someone else is replying',
    es: 'Lines e Inbox: ves cuándo otra persona está respondiendo',
    pt: 'Lines e Inbox: veja quando outra pessoa está respondendo',
  },
  items: [
    {
      product: 'groups',
      en: 'Like collision detection in Front and Missive: above the composer of a Lines chat, a line shows who else on your team has the chat open, and turns into a warning when one of them is writing a reply, so two people do not answer the same customer. An internal note counts as viewing, and the same chat on another line counts as the same chat.',
      es: 'Como la detección de colisiones de Front y Missive: arriba del campo de un chat de Lines, una línea muestra quién más del equipo tiene el chat abierto, y pasa a ser un aviso cuando alguien está escribiendo una respuesta, así dos personas no le contestan al mismo cliente. Una nota interna cuenta como mirar, y el mismo chat en otra línea cuenta como el mismo chat.',
      pt: 'Como a detecção de colisão do Front e do Missive: acima do campo de uma conversa do Lines, uma linha mostra quem mais da equipe está com a conversa aberta, e vira um aviso quando alguém está escrevendo uma resposta, assim duas pessoas não respondem ao mesmo cliente. Uma nota interna conta como ver, e a mesma conversa em outra linha conta como a mesma conversa.',
    },
    {
      product: 'inbox',
      en: 'The same in a thread you shared with your team: you and the people you shared it with see each other while it is open, and whoever is writing a reply (or a reply draft for you) shows up as replying.',
      es: 'Lo mismo en un hilo que compartiste con tu equipo: vos y las personas con las que lo compartiste se ven mientras está abierto, y quien escribe una respuesta (o un borrador de respuesta para vos) aparece como respondiendo.',
      pt: 'O mesmo em uma conversa que você compartilhou com a equipe: você e as pessoas com quem compartilhou se veem enquanto ela está aberta, e quem escreve uma resposta (ou um rascunho de resposta para você) aparece como respondendo.',
    },
  ],
} satisfies ChangelogEntry;
