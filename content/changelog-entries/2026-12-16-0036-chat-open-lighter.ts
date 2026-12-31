import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-0036-chat-open-lighter',
  date: '2026-12-16',
  title: {
    en: 'Lines and Inbox: less work when you open the inbox or a chat',
    es: 'Lines e Inbox: menos trabajo al entrar a la bandeja y al abrir un chat',
    pt: 'Lines e Inbox: menos trabalho ao entrar na caixa e ao abrir uma conversa',
  },
  items: [
    {
      product: 'groups',
      en: 'Entering Lines asks for the chat list once instead of twice, and an open chat no longer re-reads its messages right after loading. Coming back to the tab still brings everything up to date.',
      es: 'Entrar a Lines pide la lista de chats una vez y no dos, y un chat abierto ya no vuelve a leer sus mensajes apenas carga. Volver a la pestaña lo sigue poniendo todo al día.',
      pt: 'Entrar no Lines pede a lista de conversas uma vez e não duas, e uma conversa aberta não relê mais as mensagens logo depois de carregar. Voltar para a aba continua deixando tudo em dia.',
    },
    {
      product: 'inbox',
      en: 'Opening a one-to-one WhatsApp chat no longer searches every group for the groups you share with that person. The contact panel loads them on its own, and they show up as before.',
      es: 'Abrir un chat 1:1 de WhatsApp ya no busca en todos los grupos los que tenés en común con esa persona. El panel del contacto los pide aparte y aparecen como antes.',
      pt: 'Abrir uma conversa individual do WhatsApp não procura mais em todos os grupos os que você tem em comum com essa pessoa. O painel do contato os pede à parte e eles aparecem como antes.',
    },
  ],
} satisfies ChangelogEntry;
