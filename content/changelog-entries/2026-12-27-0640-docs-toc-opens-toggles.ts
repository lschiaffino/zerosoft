import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-0640-docs-toc-opens-toggles',
  date: '2026-12-27',
  title: {
    en: 'Docs: the table of contents and block links open the toggle a heading is in',
    es: 'Docs: el índice y los links a un bloque abren el toggle donde está el título',
    pt: 'Docs: o índice e os links para um bloco abrem o toggle onde está o título',
  },
  items: [
    {
      product: 'docs',
      en: 'Clicking a heading in a table of contents block did nothing when that heading was inside a closed toggle, and a link or a search result pointing to a block inside a closed toggle only highlighted the toggle. Now the closed toggles around it open, the page scrolls to the heading or block and highlights it, and the cursor goes to the heading. People who can only read the page still see the toggle highlighted, as before.',
      es: 'Tocar un título en un bloque de índice no hacía nada cuando ese título estaba adentro de un toggle cerrado, y un link o un resultado de búsqueda que llevaba a un bloque adentro de un toggle cerrado solo marcaba el toggle. Ahora se abren los toggles cerrados que lo rodean, la página baja hasta el título o el bloque y lo marca, y el cursor queda en el título. Quien solo puede leer la página sigue viendo marcado el toggle, como antes.',
      pt: 'Clicar em um título em um bloco de índice não fazia nada quando esse título estava dentro de um toggle fechado, e um link ou um resultado de busca que levava a um bloco dentro de um toggle fechado só destacava o toggle. Agora os toggles fechados ao redor se abrem, a página desce até o título ou o bloco e o destaca, e o cursor fica no título. Quem só pode ler a página continua vendo o toggle destacado, como antes.',
    },
  ],
} satisfies ChangelogEntry;
