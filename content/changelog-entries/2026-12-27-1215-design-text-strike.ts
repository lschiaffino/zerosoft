import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1215-design-text-strike',
  date: '2026-12-27',
  title: {
    en: 'Design: strikethrough text',
    es: 'Design: texto tachado',
    pt: 'Design: texto tachado',
  },
  items: [
    {
      product: 'design',
      en: 'Text in Design can now be struck through, from a new button in the toolbar or with Cmd/Ctrl+Shift+X. It shows on the canvas, in the shared view and in PNG, JPG and PDF downloads.',
      es: 'El texto de Design ahora se puede tachar, con un botón nuevo en la barra de herramientas o con Cmd/Ctrl+Shift+X. Se ve en el lienzo, en la vista compartida y en las descargas PNG, JPG y PDF.',
      pt: 'O texto do Design agora pode ser tachado, com um botão novo na barra de ferramentas ou com Cmd/Ctrl+Shift+X. Aparece na tela, na visualização compartilhada e nos downloads PNG, JPG e PDF.',
    },
  ],
} satisfies ChangelogEntry;
