import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-1153-settings-tabs-phone',
  date: '2026-11-30',
  title: {
    en: 'Settings tabs on the phone: every label readable',
    es: 'Pestañas de ajustes en el teléfono: cada nombre se lee entero',
    pt: 'Abas de configurações no celular: cada nome aparece inteiro',
  },
  items: [
    {
      product: 'platform',
      en: 'On a phone, the tabs at the top of the settings in Track, Docs and the other apps with tabs there were squeezed into the width of the screen, and their names were drawn on top of each other. Now each tab is as wide as its name and you swipe the row sideways to see the rest, with the open tab in view from the start. Moving between tabs with the keyboard brings the focused one fully into view.',
      es: 'En el teléfono, las pestañas de arriba de los ajustes de Track, Docs y las demás apps que las tienen se apretaban en el ancho de la pantalla y los nombres quedaban uno encima del otro. Ahora cada pestaña mide lo que su nombre, la fila se desliza de costado para ver las demás y la pestaña abierta arranca a la vista. Al pasar de una pestaña a otra con el teclado, la enfocada se ve entera.',
      pt: 'No celular, as abas no topo das configurações do Track, do Docs e dos outros apps que as têm ficavam espremidas na largura da tela e os nomes saíam um em cima do outro. Agora cada aba tem a largura do seu nome, a fileira desliza para o lado para mostrar as outras e a aba aberta já aparece na tela. Ao passar de uma aba para outra pelo teclado, a aba em foco aparece inteira.',
    },
  ],
} satisfies ChangelogEntry;
