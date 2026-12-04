import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-0900-design-text-shadow',
  date: '2026-12-04',
  title: {
    en: 'Design: drop shadows',
    es: 'Design: sombra paralela',
    pt: 'Design: sombra projetada',
  },
  items: [
    {
      product: 'design',
      en: 'Text, shapes, icons and lines can have a drop shadow. Turn it on from Shadow in the toolbar and set the offset, blur and color. It shows the same in the editor, the public link and the PNG, JPG and PDF downloads.',
      es: 'El texto, las formas, los íconos y las líneas pueden tener sombra paralela. Se activa desde Sombra en la barra de herramientas, con desplazamiento, desenfoque y color. Se ve igual en el editor, en el link público y en las descargas PNG, JPG y PDF.',
      pt: 'Texto, formas, ícones e linhas podem ter sombra projetada. Ative em Sombra na barra de ferramentas e ajuste deslocamento, desfoque e cor. Aparece igual no editor, no link público e nos downloads PNG, JPG e PDF.',
    },
  ],
} satisfies ChangelogEntry;
