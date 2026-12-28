import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-1615-inbox-receipt-per-email',
  date: '2026-12-08',
  title: {
    en: 'Inbox: read receipt on or off for one email',
    es: 'Inbox: confirmación de lectura prendida o apagada para un correo',
    pt: 'Inbox: confirmação de leitura ligada ou desligada para um e-mail',
  },
  items: [
    {
      product: 'inbox',
      en: 'The reply field of an email and New message have an eye next to the formatting buttons. It starts as your account setting (Settings › Accounts) and a click turns the read receipt on or off for the email you are writing, without changing the setting. After sending it goes back to the account setting. Scheduled emails follow the account setting.',
      es: 'El campo de respuesta de un correo y Mensaje nuevo tienen un ojo al lado de los botones de formato. Arranca como la opción de tu cuenta (Ajustes › Cuentas) y con un click prende o apaga la confirmación de lectura del correo que estás escribiendo, sin cambiar la opción. Después de mandarlo vuelve a la opción de la cuenta. Los correos programados siguen la opción de la cuenta.',
      pt: 'O campo de resposta de um e-mail e Nova mensagem têm um olho ao lado dos botões de formatação. Ele começa como a opção da sua conta (Configurações › Contas) e um clique liga ou desliga a confirmação de leitura do e-mail que você está escrevendo, sem mudar a opção. Depois do envio volta à opção da conta. Os e-mails agendados seguem a opção da conta.',
    },
  ],
} satisfies ChangelogEntry;
