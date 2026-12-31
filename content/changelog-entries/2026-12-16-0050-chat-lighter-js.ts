import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-0050-chat-lighter-js',
  date: '2026-12-16',
  title: {
    en: 'Lines and Inbox: chats paint sooner on phones',
    es: 'Lines e Inbox: los chats se ven antes en el celular',
    pt: 'Lines e Inbox: as conversas aparecem antes no celular',
  },
  items: [
    {
      product: 'groups',
      en: 'Opening a chat downloads and runs less code before the messages show. The details panel, the person card, the long-press menu, the HubSpot panel and the poll, event, contact, report and new task dialogs load on their own once the chat is on screen, so they are ready when you open them.',
      es: 'Abrir un chat baja y ejecuta menos código antes de mostrar los mensajes. El panel de detalles, la ficha de una persona, el menú del toque largo, el panel de HubSpot y los cuadros de encuesta, evento, contacto, reportar y nueva tarea se cargan solos cuando el chat ya está en pantalla, así están listos cuando los abrís.',
      pt: 'Abrir uma conversa baixa e executa menos código antes de mostrar as mensagens. O painel de detalhes, a ficha de uma pessoa, o menu do toque longo, o painel do HubSpot e as janelas de enquete, evento, contato, denunciar e nova tarefa carregam sozinhos quando a conversa já está na tela, então ficam prontos quando você os abre.',
    },
    {
      product: 'inbox',
      en: 'The same for Inbox: the contact info panel, the email person panel, email threads and the new chat, subscriptions and Inbox Zero dialogs load after the chat is on screen.',
      es: 'Lo mismo en Inbox: el panel de info del contacto, el de la persona de un correo, los hilos de correo y los cuadros de nuevo chat, suscripciones e Inbox Zero se cargan cuando el chat ya está en pantalla.',
      pt: 'O mesmo no Inbox: o painel de informações do contato, o da pessoa de um e-mail, as conversas de e-mail e as janelas de nova conversa, inscrições e Inbox Zero carregam quando a conversa já está na tela.',
    },
  ],
} satisfies ChangelogEntry;
