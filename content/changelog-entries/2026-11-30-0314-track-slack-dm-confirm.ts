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
      en: 'When you turn on Slack messages in Track settings, Notifications, Track sends the Slack account it found with your email one message with a Confirm in Track button. Open it while signed in, check that the account is yours and press Yes, it\'s me. Your notifications start only then. Until you confirm, the settings show which account it messaged, and you can send the message again or cancel. The link expires after 24 hours. If you were already linked, your current account keeps getting notifications until you confirm a new one.',
      es: 'Cuando prendés los mensajes de Slack en Ajustes de Track, Avisos, Track le manda a la cuenta de Slack que encontró con tu email un mensaje con un botón Confirmar en Track. Abrilo con tu sesión, fijate que la cuenta sea la tuya y tocá Sí, soy yo. Tus avisos empiezan a llegar recién ahí. Mientras no confirmás, los ajustes muestran a qué cuenta le escribió, y podés mandar el mensaje de nuevo o cancelar. El link vence a las 24 horas. Si ya estabas vinculado, tu cuenta actual sigue recibiendo avisos hasta que confirmes una nueva.',
      pt: 'Quando você ativa as mensagens do Slack em Configurações do Track, Avisos, o Track envia para a conta do Slack que encontrou com seu email uma mensagem com um botão Confirmar no Track. Abra com sua sessão, confira que a conta é sua e toque em Sim, sou eu. Seus avisos só começam a chegar aí. Enquanto você não confirma, as configurações mostram para qual conta ele escreveu, e você pode enviar a mensagem de novo ou cancelar. O link expira em 24 horas. Se você já estava vinculado, sua conta atual continua recebendo avisos até você confirmar uma nova.',
    },
  ],
} satisfies ChangelogEntry;
