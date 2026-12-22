import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-1513-pulse-insight-dashboards',
  date: '2026-12-22',
  title: {
    en: 'Pulse: choose the dashboards of an insight',
    es: 'Pulse: elegí los tableros de un insight',
    pt: 'Pulse: escolha os painéis de um insight',
  },
  items: [
    {
      product: 'pulse',
      en: 'The Dashboards button on an insight lists every dashboard of the project with a checkbox: check one to add the insight, uncheck it to take it off. You can search the list and create a new dashboard with the insight already in it. Below the result, the insight links to the dashboards it is on.',
      es: 'El botón Tableros de un insight lista todos los tableros del proyecto con una casilla: marcás uno para sumar el insight y lo desmarcás para sacarlo. Podés buscar en la lista y crear un tablero nuevo con el insight adentro. Debajo del resultado, el insight enlaza a los tableros donde está.',
      pt: 'O botão Painéis de um insight lista todos os painéis do projeto com uma caixa: marque um para adicionar o insight e desmarque para tirá-lo. Dá para buscar na lista e criar um painel novo com o insight dentro. Abaixo do resultado, o insight leva aos painéis onde ele está.',
    },
  ],
} satisfies ChangelogEntry;
