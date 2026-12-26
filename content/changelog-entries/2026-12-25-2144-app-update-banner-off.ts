import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-2144-app-update-banner-off',
  date: '2026-12-25',
  title: {
    en: 'No more "A new version is ready" notice',
    es: 'Se fue el aviso de "Hay una versión nueva"',
    pt: 'Saiu o aviso de "Há uma versão nova"',
  },
  items: [
    {
      product: 'platform',
      en: 'The floating notice that asked you to reload when a new version of zerosoft went live no longer shows up. You get the new version the next time you open or reload the app.',
      es: 'El cartel flotante que te pedía recargar cuando salía una versión nueva de zerosoft ya no aparece. La versión nueva te llega la próxima vez que abrís o recargás la app.',
      pt: 'O aviso flutuante que pedia para recarregar quando saía uma versão nova do zerosoft não aparece mais. A versão nova chega na próxima vez que você abrir ou recarregar o app.',
    },
  ],
} satisfies ChangelogEntry;
