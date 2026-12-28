import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-1410-lines-inbox-event-rsvps',
  date: '2026-12-12',
  title: {
    en: 'Lines and Inbox: see who is going to a WhatsApp event',
    es: 'Lines e Inbox: ver quién va a un evento de WhatsApp',
    pt: 'Lines e Inbox: ver quem vai a um evento do WhatsApp',
  },
  items: [
    {
      product: 'groups',
      en: 'The card of a WhatsApp event shows how many people are going, maybe or not going, and See who is going lists them by answer, with the line answer marked as yours. People who cannot see phone numbers see them masked. Answers arrive on lines connected by QR once our WhatsApp server is updated. Not tried with a real phone yet.',
      es: 'La tarjeta de un evento de WhatsApp muestra cuántos van, quizás o no van, y Ver quién va los lista por respuesta, con la de la línea marcada como tuya. Quien no ve números de teléfono los ve enmascarados. Las respuestas llegan en las líneas conectadas por QR cuando nuestro servidor de WhatsApp esté actualizado. Todavía no está probado con un teléfono real.',
      pt: 'O cartão de um evento do WhatsApp mostra quantos vão, talvez ou não vão, e Ver quem vai lista as pessoas por resposta, com a da linha marcada como sua. Quem não vê números de telefone os vê mascarados. As respostas chegam nas linhas conectadas por QR quando o nosso servidor de WhatsApp estiver atualizado. Ainda não foi testado com um celular real.',
    },
    {
      product: 'inbox',
      en: 'The same in the WhatsApp chats of Inbox.',
      es: 'Lo mismo en los chats de WhatsApp de Inbox.',
      pt: 'O mesmo nas conversas do WhatsApp do Inbox.',
    },
  ],
} satisfies ChangelogEntry;
