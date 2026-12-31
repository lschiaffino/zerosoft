import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-0150-inbox-api-reply',
  date: '2026-12-28',
  title: {
    en: 'Inbox API: reply, schedule or leave a draft',
    es: 'API de Inbox: responder, programar o dejar un borrador',
    pt: 'API do Inbox: responder, agendar ou deixar um rascunho',
  },
  items: [
    {
      product: 'inbox',
      en: 'With an API key with inbox:write, POST /api/v1/inbox/threads/:id/messages answers a thread like the reply field: it sends now through the account of the thread (an email as a reply to all with the signature, a WhatsApp chat as a message), schedules it with sendAt, or saves it as the draft of the thread with draft. A clientId makes the send safe to retry. Reading a thread through the API also returns its draft.',
      es: 'Con una API key con inbox:write, POST /api/v1/inbox/threads/:id/messages responde un hilo como el campo de respuesta: lo manda ya por la cuenta del hilo (un correo como respuesta a todos con la firma, un chat de WhatsApp como mensaje), lo programa con sendAt o lo guarda como borrador del hilo con draft. Un clientId permite reintentar sin mandar dos veces. Leer un hilo por la API también devuelve su borrador.',
      pt: 'Com uma chave de API com inbox:write, POST /api/v1/inbox/threads/:id/messages responde uma conversa como o campo de resposta: envia agora pela conta da conversa (um e-mail como resposta a todos com a assinatura, uma conversa do WhatsApp como mensagem), agenda com sendAt ou salva como rascunho da conversa com draft. Um clientId permite tentar de novo sem enviar duas vezes. Ler uma conversa pela API também devolve o rascunho.',
    },
  ],
} satisfies ChangelogEntry;
