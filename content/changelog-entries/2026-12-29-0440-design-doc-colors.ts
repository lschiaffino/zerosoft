import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-0440-design-doc-colors',
  date: '2026-12-29',
  title: {
    en: 'Design: reuse the colors already in your design',
    es: 'Design: reusá los colores que ya tiene tu diseño',
    pt: 'Design: reutilize as cores que já estão no seu design',
  },
  items: [
    {
      product: 'design',
      en: 'The Brand tab now shows the colors already used in the design, across every page, most used first. Click one to apply it to the selected elements, or to the page background when nothing is selected.',
      es: 'La pestaña Marca ahora muestra los colores que ya usa el diseño, en todas las páginas, del más usado al menos usado. Hacé clic en uno para aplicarlo a los elementos elegidos, o al fondo de la página si no elegiste nada.',
      pt: 'A aba Marca agora mostra as cores já usadas no design, em todas as páginas, da mais usada para a menos usada. Clique em uma para aplicá-la aos elementos selecionados, ou ao fundo da página quando nada estiver selecionado.',
    },
  ],
} satisfies ChangelogEntry;
