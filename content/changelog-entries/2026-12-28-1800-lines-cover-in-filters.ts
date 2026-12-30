import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1800-lines-cover-in-filters',
  date: '2026-12-28',
  title: {
    en: 'Lines and Inbox: viewing someone else\'s setup now lives in Filters',
    es: 'Lines e Inbox: ver la organización de otra persona ahora está en Filtros',
    pt: 'Lines e Inbox: ver a organização de outra pessoa agora fica em Filtros',
  },
  items: [
    {
      product: 'groups',
      en: 'When you cover a line that is in someone else\'s name, the inbox no longer adds buttons under the title. Open Filters: at the top you get "View as they organize it". While you look at their setup, a single line tells you it is read-only, with a Back button, and Filters has "Back to my own setup" and "Save to my lists", which turns their lists and folders into yours to change. Their setup stays as it was.',
      es: 'Cuando cubrís una línea que está a nombre de otra persona, la bandeja ya no suma botones debajo del título. Abrí Filtros: arriba tenés "Ver como la organiza". Mientras mirás su organización, un solo renglón te avisa que es solo para leer, con un botón Volver, y en Filtros están "Volver a mi organización" y "Guardar en mis listas", que pasa sus listas y carpetas a ser tuyas para cambiarlas. Lo suyo queda como estaba.',
      pt: 'Quando você cobre uma linha que está no nome de outra pessoa, a caixa não soma mais botões embaixo do título. Abra Filtros: no topo aparece "Ver como organiza". Enquanto você olha a organização dela, uma única linha avisa que é só para leitura, com um botão Voltar, e em Filtros ficam "Voltar para a minha organização" e "Salvar nas minhas listas", que transforma as listas e pastas dela em suas para mudar. A dela continua como estava.',
    },
    {
      product: 'inbox',
      en: 'Shared with me has a single "Order" button instead of several: it opens a menu with "View as the sharer organizes it", "Save to my order" and "Back to my own order".',
      es: 'Compartidos conmigo tiene un solo botón, "Orden", en vez de varios: abre un menú con "Ver como lo organiza quien compartió", "Guardar en mi orden" y "Volver a mi orden".',
      pt: 'Compartilhados comigo tem um único botão, "Ordem", em vez de vários: ele abre um menu com "Ver como organiza quem compartilhou", "Salvar na minha ordem" e "Voltar para a minha ordem".',
    },
  ],
} satisfies ChangelogEntry;
