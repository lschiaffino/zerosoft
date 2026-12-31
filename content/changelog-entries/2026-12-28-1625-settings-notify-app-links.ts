import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1625-settings-notify-app-links',
  date: '2026-12-28',
  title: {
    en: 'Settings: notifications only link to apps you use',
    es: 'Ajustes: los avisos solo te llevan a las apps que usás',
    pt: 'Configurações: os avisos só levam aos apps que você usa',
  },
  items: [
    {
      product: 'platform',
      en: 'In Settings › Notifications, the links to each app\'s own notifications now show only the apps you have. Someone without Track no longer sees a Track link that led nowhere, and with none of those apps the section is gone.',
      es: 'En Ajustes › Avisos, los links a los avisos de cada app ahora muestran solo las apps que tenés. Si no tenés Track, ya no ves un link a Track que no llevaba a ningún lado, y sin ninguna de esas apps la sección no aparece.',
      pt: 'Em Configurações › Avisos, os links para os avisos de cada app agora mostram só os apps que você tem. Quem não tem o Track não vê mais um link para o Track que não levava a lugar nenhum, e sem nenhum desses apps a seção some.',
    },
  ],
} satisfies ChangelogEntry;
