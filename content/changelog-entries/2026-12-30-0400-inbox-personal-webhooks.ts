import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-0400-inbox-personal-webhooks',
  date: '2026-12-30',
  title: {
    en: 'Personal Inbox webhooks, through the API and the MCP',
    es: 'Webhooks personales de Inbox, por la API y por el MCP',
    pt: 'Webhooks pessoais do Inbox, pela API e pelo MCP',
  },
  items: [
    {
      product: 'inbox',
      en: 'Your agent can now hear the moment a message reaches your Inbox: create a webhook with POST /api/v1/inbox/webhooks (or through the zerosoft MCP connected with your API key) and every new message from someone else on WhatsApp, Gmail or Outlook arrives as inbox.message.received, signed and retried, so it can answer right away instead of checking every few minutes. It is yours alone: it only carries your own inbox, never another member\'s and never chats locked with a PIN, and workspace admins do not see or manage it.',
      es: 'Tu agente ahora se entera en el momento en que llega un mensaje a tu Inbox: creá un webhook con POST /api/v1/inbox/webhooks (o por el MCP de zerosoft conectado con tu API key) y cada mensaje nuevo de otra persona por WhatsApp, Gmail u Outlook llega como inbox.message.received, firmado y con reintentos, para que responda enseguida en vez de revisar cada pocos minutos. Es solo tuyo: lleva únicamente tu bandeja, nunca la de otro miembro ni los chats bloqueados con PIN, y los admins del workspace no lo ven ni lo manejan.',
      pt: 'Seu agente agora fica sabendo no momento em que chega uma mensagem ao seu Inbox: crie um webhook com POST /api/v1/inbox/webhooks (ou pelo MCP do zerosoft conectado com sua API key) e cada mensagem nova de outra pessoa no WhatsApp, Gmail ou Outlook chega como inbox.message.received, assinada e com novas tentativas, para que ele responda na hora em vez de verificar a cada poucos minutos. É só seu: leva apenas a sua caixa, nunca a de outro membro nem os chats bloqueados com PIN, e os admins do workspace não o veem nem o gerenciam.',
    },
  ],
} satisfies ChangelogEntry;
