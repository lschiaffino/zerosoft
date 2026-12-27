import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-0107-crm-log-sms-linkedin-mail',
  date: '2026-12-19',
  title: {
    en: 'CRM: log SMS, LinkedIn messages and postal mail',
    es: 'CRM: registrar SMS, mensajes de LinkedIn y correo postal',
    pt: 'CRM: registrar SMS, mensagens do LinkedIn e correio',
  },
  items: [
    {
      product: 'crm',
      en: 'Logging a call on a contact, company or deal now asks for the channel: phone call, WhatsApp, SMS, LinkedIn message or postal mail. Each channel offers its own outcomes (replied, delivered or read without reply for messages, none for postal mail), and only calls ask for a duration. The touch shows on the timeline with its channel and icon, and the API accepts the same channel.',
      es: 'Registrar una llamada en un contacto, una empresa o un deal ahora pide el canal: llamada, WhatsApp, SMS, mensaje de LinkedIn o correo postal. Cada canal ofrece sus resultados (respondió, entregado o leído sin respuesta en los mensajes, ninguno en el correo postal), y solo las llamadas piden duración. El toque queda en el timeline con su canal e ícono, y la API acepta el mismo canal.',
      pt: 'Registrar uma ligação em um contato, empresa ou negócio agora pede o canal: ligação, WhatsApp, SMS, mensagem do LinkedIn ou correio. Cada canal oferece seus resultados (respondeu, entregue ou lido sem resposta nas mensagens, nenhum no correio), e só as ligações pedem duração. O toque fica no timeline com o canal e o ícone, e a API aceita o mesmo canal.',
    },
  ],
} satisfies ChangelogEntry;
