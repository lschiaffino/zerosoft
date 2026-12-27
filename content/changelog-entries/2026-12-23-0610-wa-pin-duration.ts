import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-0610-wa-pin-duration',
  date: '2026-12-23',
  title: {
    en: 'Pin a message for 24 hours, 7 days or 30 days',
    es: 'Fijar un mensaje por 24 horas, 7 días o 30 días',
    pt: 'Fixar uma mensagem por 24 horas, 7 dias ou 30 dias',
  },
  items: [
    {
      product: 'groups',
      en: 'Pin in the message menu of Lines asks how long the pin lasts, as on WhatsApp: 24 hours, 7 days (selected) or 30 days. When the time is up the message leaves the pinned bar on its own, here and on the phone. A pin made on the phone keeps the length chosen there. Pins from before do not expire.',
      es: 'Fijar en el menú del mensaje de Lines pregunta cuánto dura, como en WhatsApp: 24 horas, 7 días (elegido) o 30 días. Cuando se cumple el tiempo, el mensaje sale solo de la franja de fijados, acá y en el teléfono. Un pin hecho en el teléfono dura lo que se eligió allá. Los fijados de antes no vencen.',
      pt: 'Fixar no menu da mensagem do Lines pergunta quanto tempo dura, como no WhatsApp: 24 horas, 7 dias (selecionado) ou 30 dias. Quando o tempo acaba, a mensagem sai sozinha da faixa de fixadas, aqui e no celular. Uma mensagem fixada no celular dura o que foi escolhido lá. As fixadas de antes não vencem.',
    },
    {
      product: 'inbox',
      en: 'The same choice when you pin a message in a WhatsApp chat in Inbox.',
      es: 'La misma elección al fijar un mensaje en un chat de WhatsApp de Inbox.',
      pt: 'A mesma escolha ao fixar uma mensagem numa conversa de WhatsApp do Inbox.',
    },
  ],
} satisfies ChangelogEntry;
