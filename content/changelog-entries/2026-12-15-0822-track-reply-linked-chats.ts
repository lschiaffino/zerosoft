import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-0822-track-reply-linked-chats',
  date: '2026-12-15',
  title: {
    en: 'Track: tell every customer who asked, from the issue',
    es: 'Track: avisale a cada cliente que lo pidió, desde el issue',
    pt: 'Track: avise cada cliente que pediu, direto do issue',
  },
  items: [
    {
      product: 'track',
      en: 'When Chat conversations are linked to an issue, its Customer requests section has a button to reply in all of them at once. The message goes out as a team reply in each conversation, and resolved ones reopen so the customer sees it. Once the issue is done, the button stands out with a reminder to let the customers know.',
      es: 'Cuando hay conversaciones de Chat vinculadas a un issue, su sección Pedidos de clientes tiene un botón para responder en todas de una vez. El mensaje sale como respuesta del equipo en cada conversación, y las resueltas se reabren para que el cliente lo vea. Con el issue terminado, el botón se destaca con un recordatorio para avisarles a los clientes.',
      pt: 'Quando há conversas do Chat vinculadas a um issue, a seção Pedidos de clientes tem um botão para responder em todas de uma vez. A mensagem sai como resposta da equipe em cada conversa, e as resolvidas são reabertas para o cliente ver. Com o issue concluído, o botão se destaca com um lembrete para avisar os clientes.',
    },
  ],
} satisfies ChangelogEntry;
