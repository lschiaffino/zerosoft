import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-1721-forms-welcome-enter',
  date: '2026-12-04',
  title: {
    en: 'Forms: Enter starts the form from the welcome screen',
    es: 'Forms: Enter empieza el formulario desde la bienvenida',
    pt: 'Forms: Enter começa o formulário na tela de boas-vindas',
  },
  items: [
    {
      product: 'forms',
      en: 'The welcome screen says "press Enter", and now Enter starts the form. Before, it only worked after pressing Tab to reach the button. The title of each screen no longer shows a frame around it.',
      es: 'La bienvenida dice "tocá Enter", y ahora Enter empieza el formulario. Antes solo andaba después de llegar al botón con Tab. El título de cada pantalla ya no aparece con un marco alrededor.',
      pt: 'A tela de boas-vindas diz "pressione Enter", e agora Enter começa o formulário. Antes só funcionava depois de chegar ao botão com Tab. O título de cada tela não aparece mais com uma moldura em volta.',
    },
  ],
} satisfies ChangelogEntry;
