import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-0907-liquid-side-arrow',
  date: '2026-12-05',
  title: {
    en: 'Liquid look: the sidebar arrow covers the item below it',
    es: 'Aspecto Líquido: la flecha del sidebar tapa el ítem de abajo',
    pt: 'Aparência Líquido: a seta da barra lateral cobre o item de baixo',
  },
  items: [
    {
      product: 'platform',
      en: 'With the Liquid look, when the sidebar list doesn\'t fit, the arrow at its foot let the item behind it show through the glass, gray as if it were disabled. The arrow now covers it, in light and dark mode.',
      es: 'Con el aspecto Líquido, cuando la lista del sidebar no entra, la flecha del pie dejaba ver el ítem de atrás a través del vidrio, gris como si estuviera deshabilitado. Ahora la flecha lo tapa, en claro y en oscuro.',
      pt: 'Com a aparência Líquido, quando a lista da barra lateral não cabe, a seta no rodapé deixava o item de trás aparecer através do vidro, cinza como se estivesse desativado. Agora a seta o cobre, no modo claro e no escuro.',
    },
  ],
} satisfies ChangelogEntry;
