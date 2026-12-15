import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-0817-inbox-wa-quick-replies',
  date: '2026-12-15',
  title: {
    en: 'Inbox: quick replies in WhatsApp chats',
    es: 'Inbox: respuestas rápidas en chats de WhatsApp',
    pt: 'Inbox: respostas rápidas nas conversas do WhatsApp',
  },
  items: [
    {
      product: 'inbox',
      en: 'The quick replies of email now work in WhatsApp chats too. When the last message is from the other person, click into the empty message field and three short replies show above it, written as chat messages in the language of the chat; in a group they answer the last message someone else wrote. Click one, or press the up arrow, move with the arrows and press Enter, and it goes into the field for you to edit. Nothing is sent on its own, and opening a chat does not ask for them.',
      es: 'Las respuestas rápidas del correo ahora también están en los chats de WhatsApp. Cuando el último mensaje es de la otra persona, tocá el campo vacío y aparecen arriba tres respuestas cortas, escritas como mensajes de chat en el idioma del chat; en un grupo responden al último mensaje que escribió otra persona. Hacé clic en una, o apretá la flecha arriba, movete con las flechas y apretá Enter, y queda en el campo para que la edites. Nada sale solo, y abrir un chat no las pide.',
      pt: 'As respostas rápidas do e-mail agora também estão nas conversas do WhatsApp. Quando a última mensagem é da outra pessoa, toque no campo vazio e aparecem acima três respostas curtas, escritas como mensagens de conversa no idioma da conversa; num grupo elas respondem à última mensagem que outra pessoa escreveu. Clique em uma, ou aperte a seta para cima, mova-se com as setas e aperte Enter, e ela vai para o campo para você editar. Nada é enviado sozinho, e abrir uma conversa não as pede.',
    },
  ],
} satisfies ChangelogEntry;
