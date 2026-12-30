import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-1618-site-footer-colors-mobile-cta',
  date: '2026-12-30',
  title: {
    en: 'Site: readable app marks in the footer, and a bigger Start free on phones',
    es: 'Sitio: las marcas de las apps se leen en el pie, y Empezá gratis más grande en el teléfono',
    pt: 'Site: as marcas dos apps se leem no rodapé, e Comece grátis maior no celular',
  },
  items: [
    {
      product: 'platform',
      en: 'On the dark footer and the closing list of apps, the darker app colors (Books, Sign, Inbox) almost disappeared, and in dark mode the lighter ones did the same. Each mark is now mixed toward the band’s text color, so every app reads at 5:1 or better in light and dark.',
      es: 'Sobre el pie oscuro y la lista de apps del cierre, los colores más oscuros (Books, Sign, Inbox) casi no se veían, y en modo oscuro pasaba lo mismo con los claros. Ahora cada marca se mezcla hacia el color del texto de la banda y todas se leen con un contraste de 5:1 o más, en claro y en oscuro.',
      pt: 'No rodapé escuro e na lista de apps do fechamento, as cores mais escuras (Books, Sign, Inbox) quase sumiam, e no modo escuro acontecia o mesmo com as claras. Agora cada marca se mistura com a cor do texto da faixa e todas se leem com contraste de 5:1 ou mais, no claro e no escuro.',
    },
    {
      product: 'platform',
      en: 'On phones, Start free in the header was 32px tall next to a 40px menu button. Both are 40px now, easier to tap.',
      es: 'En el teléfono, Empezá gratis medía 32px de alto al lado del botón del menú de 40px. Ahora los dos miden 40px y se tocan más fácil.',
      pt: 'No celular, Comece grátis tinha 32px de altura ao lado do botão de menu de 40px. Agora os dois têm 40px e ficam mais fáceis de tocar.',
    },
  ],
} satisfies ChangelogEntry;
