import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-0215-docs-subpages-in-page',
  date: '2026-12-20',
  title: {
    en: 'Docs: create a subpage from the text with /page, and see the subpages on the page',
    es: 'Docs: crear una subpágina desde el texto con /página, y ver las subpáginas en la página',
    pt: 'Docs: criar uma subpágina a partir do texto com /página, e ver as subpáginas na página',
  },
  items: [
    {
      product: 'docs',
      en: 'Type /page on any line to create a subpage: its link stays on that line and the new page opens so you can write it. Typing [[ and a name that does not exist now offers to create that subpage without leaving the page, and "Link to page" in the / menu opens the same page picker. Subpages created from the sidebar are listed at the end of their parent page, so a parent page works as an index of what is inside it.',
      es: 'Escribí /página en cualquier línea para crear una subpágina: su link queda en esa línea y la página nueva se abre para que la escribas. Al tipear [[ y un nombre que no existe, ahora se ofrece crear esa subpágina sin salir de la página, y "Link a página" en el menú / abre el mismo buscador de páginas. Las subpáginas creadas desde el sidebar aparecen listadas al final de la página que las contiene, así una página madre funciona como índice de lo que tiene adentro.',
      pt: 'Digite /página em qualquer linha para criar uma subpágina: o link fica nessa linha e a página nova se abre para você escrever. Ao digitar [[ e um nome que não existe, agora aparece a opção de criar essa subpágina sem sair da página, e "Link para página" no menu / abre o mesmo buscador de páginas. As subpáginas criadas pela barra lateral aparecem listadas no fim da página que as contém, então uma página mãe funciona como índice do que tem dentro.',
    },
  ],
} satisfies ChangelogEntry;
