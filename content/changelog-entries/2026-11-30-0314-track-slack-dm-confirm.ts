import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-0314-track-slack-dm-confirm',
  date: '2026-11-30',
  title: {
    en: 'Track: confirm your Slack account before notifications start',
    es: 'Track: confirmá tu cuenta de Slack antes de que empiecen los avisos',
    pt: 'Track: confirme sua conta do Slack antes de os avisos começarem',
  },
  items: [
    {
      product: 'track',
      en: 'When you turn on Slack messages in Track settings, Notifications, Track sends the Slack account it found with your email one message with a Yes, it\'s me button. Your notifications start only after you press it. Until then, the settings show which account it messaged, and you can send the message again or cancel. The button expires after 24 hours. Accounts that were already linked keep working as before.',
      es: 'Cuando prendés los mensajes de Slack en Ajustes de Track, Avisos, Track le manda a la cuenta de Slack que encontró con tu email un mensaje con un botón Sí, soy yo. Tus avisos empiezan a llegar recién cuando lo tocás. Mientras tanto, los ajustes muestran a qué cuenta le escribió, y podés mandar el mensaje de nuevo o cancelar. El botón vence a las 24 horas. Las cuentas que ya estaban vinculadas siguen andando como antes.',
      pt: 'Quando você ativa as mensagens do Slack em Configurações do Track, Avisos, o Track envia para a conta do Slack que encontrou com seu email uma mensagem com um botão Sim, sou eu. Seus avisos só começam depois que você toca nele. Enquanto isso, as configurações mostram para qual conta ele escreveu, e você pode enviar a mensagem de novo ou cancelar. O botão expira em 24 horas. As contas que já estavam vinculadas continuam funcionando como antes.',
    },
  ],
} satisfies ChangelogEntry;
