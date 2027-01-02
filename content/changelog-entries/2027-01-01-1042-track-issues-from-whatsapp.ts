import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-1042-track-issues-from-whatsapp',
  date: '2027-01-01',
  title: {
    en: 'Create or link a Track issue from a WhatsApp chat',
    es: 'Crear o vincular un issue de Track desde un chat de WhatsApp',
    pt: 'Criar ou vincular um issue do Track a partir de uma conversa do WhatsApp',
  },
  items: [
    {
      product: 'track',
      en: 'The chat panel in Lines (Tasks tab) and in Inbox (CRM tab) has a Track section, like Chat already had: create an issue in one of your teams with the last messages as context, or link the chat to an existing issue by its ID. Each chat counts as a customer request on the issue, with a link back to the chat, and the panel shows the issue with its status. Phone numbers are left out of what goes to Track.',
      es: 'El panel del chat en Lines (pestaña Tareas) y en Inbox (pestaña CRM) tiene una sección de Track, como ya tenía Chat: crear un issue en uno de tus teams con los últimos mensajes como contexto, o vincular el chat a un issue que ya existe por su ID. Cada chat cuenta como pedido de cliente del issue, con el link de vuelta al chat, y el panel muestra el issue con su estado. Lo que pasa a Track va sin números de teléfono.',
      pt: 'O painel da conversa no Lines (aba Tarefas) e no Inbox (aba CRM) tem uma seção do Track, como o Chat já tinha: criar um issue em um dos seus teams com as últimas mensagens como contexto, ou vincular a conversa a um issue existente pelo ID. Cada conversa conta como pedido de cliente do issue, com o link de volta para a conversa, e o painel mostra o issue com o status. O que vai para o Track não leva números de telefone.',
    },
  ],
} satisfies ChangelogEntry;
