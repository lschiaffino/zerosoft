import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-2200-inbox-api-full',
  date: '2027-01-01',
  title: {
    en: 'Inbox API and MCP: start chats, send files and act on messages',
    es: 'API y MCP de Inbox: empezar chats, mandar archivos y actuar sobre los mensajes',
    pt: 'API e MCP do Inbox: começar conversas, enviar arquivos e agir sobre as mensagens',
  },
  items: [
    {
      product: 'inbox',
      en: 'The Inbox API now does what the app does. POST /api/v1/inbox/threads starts a WhatsApp chat with a phone number or sends a new email. Replies take files (photos, videos, audio, voice notes, documents and stickers, with a caption) by URL or as multipart, quote a message with replyTo, mention people in groups, and send polls, contacts and events. POST /api/v1/inbox/messages/:id/actions reacts, edits, stars, pins, hides, forwards, votes and answers events; DELETE deletes for everyone; GET .../media downloads the file. Threads also take favorite, mute, follow-up and folder actions, and /presence shows typing.',
      es: 'La API de Inbox ahora hace lo mismo que la app. POST /api/v1/inbox/threads empieza un chat de WhatsApp con un número o manda un correo nuevo. Las respuestas llevan archivos (fotos, videos, audios, notas de voz, documentos y stickers, con pie) por URL o en multipart, citan un mensaje con replyTo, mencionan gente en grupos y mandan encuestas, contactos y eventos. POST /api/v1/inbox/messages/:id/actions reacciona, edita, destaca, fija, oculta, reenvía, vota y responde eventos; DELETE borra para todos; GET .../media baja el archivo. Los hilos también aceptan favorito, silenciar, seguimiento y carpetas, y /presence muestra escribiendo.',
      pt: 'A API do Inbox agora faz o mesmo que o app. POST /api/v1/inbox/threads começa uma conversa de WhatsApp com um número ou envia um e-mail novo. As respostas levam arquivos (fotos, vídeos, áudios, mensagens de voz, documentos e figurinhas, com legenda) por URL ou em multipart, citam uma mensagem com replyTo, mencionam pessoas em grupos e enviam enquetes, contatos e eventos. POST /api/v1/inbox/messages/:id/actions reage, edita, favorita, fixa, oculta, encaminha, vota e responde eventos; DELETE apaga para todos; GET .../media baixa o arquivo. As conversas também aceitam favorito, silenciar, acompanhamento e pastas, e /presence mostra digitando.',
    },
    {
      product: 'platform',
      en: 'All of the Inbox API is now in the MCP, but only with an API key you created yourself with an Inbox scope: an agent with your key sees only your inbox, and OAuth connections and other members never get in.',
      es: 'Toda la API de Inbox ahora está en el MCP, pero solo con una API key que creaste vos con un scope de Inbox: un agente con tu key ve solo tu bandeja, y las conexiones OAuth y los otros miembros nunca entran.',
      pt: 'Toda a API do Inbox agora está no MCP, mas só com uma chave de API que você mesmo criou com um escopo do Inbox: um agente com a sua chave vê só a sua caixa, e conexões OAuth e outros membros nunca entram.',
    },
  ],
} satisfies ChangelogEntry;
