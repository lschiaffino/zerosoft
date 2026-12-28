import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-talk-message-menu-fits',
  date: '2026-12-10',
  title: {
    en: 'The message menu in Talk opens whole on the last messages',
    es: 'El menú de un mensaje de Talk se abre entero en los últimos mensajes',
    pt: 'O menu de uma mensagem do Talk abre inteiro nas últimas mensagens',
  },
  items: [
    {
      product: 'talk',
      en: 'The ⋯ menu of a message near the bottom of a channel was cut off by the message box, so only its first option showed. It now opens above the message when there is no room below, with every option in view, on desktop and on the phone.',
      es: 'El menú ⋯ de un mensaje cerca del final de un canal quedaba cortado por el cuadro de texto y solo se veía la primera opción. Ahora se abre arriba del mensaje cuando no entra abajo, con todas las opciones a la vista, en la compu y en el teléfono.',
      pt: 'O menu ⋯ de uma mensagem perto do fim de um canal ficava cortado pela caixa de texto e só a primeira opção aparecia. Agora ele abre acima da mensagem quando não cabe embaixo, com todas as opções à vista, no computador e no celular.',
    },
  ],
} satisfies ChangelogEntry;
