import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-1720-docs-all-toggles',
  date: '2026-12-29',
  title: {
    en: 'Docs: open or close every toggle on a page at once',
    es: 'Docs: abrir o cerrar todos los toggles de una página de una vez',
    pt: 'Docs: abrir ou fechar todos os toggles de uma página de uma vez',
  },
  items: [
    {
      product: 'docs',
      en: 'Pages with many toggles meant clicking each arrow. Now the page menu (•••) has "Expand all toggles" when any of them is closed and "Collapse all toggles" when they are all open, and ⌘⌥T (Ctrl+Alt+T on Windows and Linux) does the same from the keyboard. It covers toggle lists and toggle headings, nested ones included, and the page remembers it. If the cursor was inside a toggle that closes, it moves to that toggle instead of getting lost.',
      es: 'En una página con muchos toggles había que tocar cada flechita. Ahora el menú de la página (•••) tiene "Abrir todos los desplegables" cuando alguno está cerrado y "Cerrar todos los desplegables" cuando están todos abiertos, y ⌘⌥T (Ctrl+Alt+T en Windows y Linux) hace lo mismo desde el teclado. Vale para listas desplegables y títulos desplegables, también los que están uno adentro de otro, y la página lo recuerda. Si el cursor estaba adentro de un toggle que se cierra, pasa a ese toggle en vez de perderse.',
      pt: 'Em uma página com muitos toggles era preciso clicar em cada setinha. Agora o menu da página (•••) tem "Expandir todos os recolhíveis" quando algum está fechado e "Recolher todos os recolhíveis" quando estão todos abertos, e ⌘⌥T (Ctrl+Alt+T no Windows e no Linux) faz o mesmo pelo teclado. Vale para listas recolhíveis e títulos recolhíveis, inclusive os que estão um dentro do outro, e a página guarda isso. Se o cursor estava dentro de um toggle que se fecha, ele passa para esse toggle em vez de se perder.',
    },
  ],
} satisfies ChangelogEntry;
