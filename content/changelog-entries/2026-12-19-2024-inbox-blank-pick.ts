import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-2024-inbox-blank-pick',
  date: '2026-12-19',
  title: {
    en: 'Inbox: the empty pane asks you to pick a chat when the list has chats',
    es: 'Inbox: el panel vacío pide elegir un chat cuando la lista tiene chats',
    pt: 'Inbox: o painel vazio pede para escolher uma conversa quando a lista tem conversas',
  },
  items: [
    {
      product: 'inbox',
      en: 'With no chat open, Inbox said "Connect an account to start" next to a full list whenever WhatsApp was linking or had disconnected. Now it says "Pick a chat to read it here", like Lines and WhatsApp Web. It asks you to connect an account only when the list is empty and nothing is connected.',
      es: 'Sin un chat abierto, Inbox decía "Conectá una cuenta para empezar" al lado de una lista llena cuando el WhatsApp se estaba vinculando o se había desconectado. Ahora dice "Elegí un chat para leerlo acá", como Lines y WhatsApp Web. Pide conectar una cuenta solo cuando la lista está vacía y no hay nada conectado.',
      pt: 'Sem uma conversa aberta, o Inbox dizia "Conecte uma conta para começar" ao lado de uma lista cheia quando o WhatsApp estava vinculando ou tinha desconectado. Agora diz "Escolha uma conversa para ler aqui", como no Lines e no WhatsApp Web. Só pede para conectar uma conta quando a lista está vazia e nada está conectado.',
    },
  ],
} satisfies ChangelogEntry;
