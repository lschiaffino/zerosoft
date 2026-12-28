import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-09-1227-track-insights-add-dashboard-keeps-choice',
  date: '2026-12-09',
  title: {
    en: 'Track: "Add to dashboard" in Insights keeps what you picked',
    es: 'Track: "Agregar a dashboard" en Insights conserva lo que elegiste',
    pt: 'Track: "Adicionar ao dashboard" em Insights mantém o que você escolheu',
  },
  items: [
    {
      product: 'track',
      en: 'If the Insights query changed while the "Add to dashboard" dialog was open, for example when going back in the browser finished late, the dialog went back to the first dashboard and rewrote the widget title. Now the dashboard you picked, the new dashboard name and an edited title stay as they are, and the widget gets the query shown when you confirm. A title you have not edited still follows the query. Editing a widget on a dashboard also starts from its saved title each time, instead of keeping a draft you cancelled.',
      es: 'Si la consulta de Insights cambiaba con el diálogo "Agregar a dashboard" abierto, por ejemplo cuando una vuelta atrás del navegador terminaba tarde, el diálogo volvía al primer dashboard y reescribía el título del widget. Ahora el dashboard elegido, el nombre del dashboard nuevo y un título editado quedan como estaban, y el widget se guarda con la consulta que se ve al confirmar. Un título que no editaste sigue a la consulta. Editar un widget de un dashboard también parte cada vez del título guardado, en vez de quedarse con un borrador cancelado.',
      pt: 'Se a consulta de Insights mudava com o diálogo "Adicionar ao dashboard" aberto, por exemplo quando uma volta do navegador terminava tarde, o diálogo voltava ao primeiro dashboard e reescrevia o título do widget. Agora o dashboard escolhido, o nome do dashboard novo e um título editado ficam como estavam, e o widget é salvo com a consulta que aparece ao confirmar. Um título que você não editou continua seguindo a consulta. Editar um widget de um dashboard também parte sempre do título salvo, em vez de manter um rascunho cancelado.',
    },
  ],
} satisfies ChangelogEntry;
