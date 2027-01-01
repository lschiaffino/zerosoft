import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-1610-site-footer-year-columns',
  date: '2027-01-01',
  title: {
    en: 'Site: the footer shows this year and fits on phones and tablets',
    es: 'Sitio: el pie muestra el año en curso y se acomoda en el teléfono y la tablet',
    pt: 'Site: o rodapé mostra o ano atual e se ajusta no celular e no tablet',
  },
  items: [
    {
      product: 'platform',
      en: 'The site footer showed "© 2026" on January 1, 2027. The year now comes from the date the page is built. On phones, Free tools and Download sit in their own columns next to Explore instead of under it, which left a blank half next to the short Developers list. Below 1180px the brand gets its own row, so the "Star on GitHub" button stays on one line.',
      es: 'El pie del sitio decía "© 2026" el 1 de enero de 2027. Ahora el año sale de la fecha en que se arma la página. En el teléfono, Herramientas gratis y Descargar van en su propia columna al lado de Explorar en vez de abajo, que dejaba media pantalla vacía junto a la lista corta de Desarrolladores. Debajo de 1180 px la marca va en su propia fila y el botón "Estrella en GitHub" queda en un renglón.',
      pt: 'O rodapé do site dizia "© 2026" em 1º de janeiro de 2027. Agora o ano vem da data em que a página é montada. No celular, Ferramentas grátis e Baixar ficam na própria coluna ao lado de Explorar em vez de embaixo, o que deixava meia tela vazia junto à lista curta de Desenvolvedores. Abaixo de 1180 px a marca fica na própria linha e o botão "Estrela no GitHub" cabe em uma linha.',
    },
  ],
} satisfies ChangelogEntry;
