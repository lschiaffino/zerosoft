import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-0200-track-saved-view-long-name',
  date: '2026-12-31',
  title: {
    en: 'Track: a saved view with a long name no longer pushes the bar off screen',
    es: 'Track: una vista guardada con un nombre largo ya no saca la barra de la pantalla',
    pt: 'Track: uma visualização salva com nome longo não empurra mais a barra para fora da tela',
  },
  items: [
    {
      product: 'track',
      en: 'When the open saved view has a long name, its button above the list now ends in "…", and the full name shows when you hover it. Display and the rest of the bar stay in view, on the computer and on the phone. In the views menu, "Save changes to…" wraps onto a second line instead of running past the edge. Before, the button was as wide as the whole name: the bar went off screen and the page scrolled sideways, and on the phone the name started past the left edge.',
      es: 'Cuando la vista guardada abierta tiene un nombre largo, su botón arriba de la lista ahora termina en "…", y el nombre completo aparece al pasar el mouse. Display y el resto de la barra se siguen viendo, en la compu y en el teléfono. En el menú de vistas, "Guardar cambios en…" baja a una segunda línea en vez de salirse por el borde. Antes el botón medía lo que el nombre entero: la barra se salía de la pantalla y la página se corría de costado, y en el teléfono el nombre arrancaba fuera del borde izquierdo.',
      pt: 'Quando a visualização salva aberta tem um nome longo, o botão dela acima da lista agora termina em "…", e o nome completo aparece ao passar o mouse. Display e o resto da barra continuam visíveis, no computador e no celular. No menu de visualizações, "Salvar mudanças em…" passa para uma segunda linha em vez de sair pela borda. Antes o botão ficava tão largo quanto o nome inteiro: a barra saía da tela e a página rolava para o lado, e no celular o nome começava fora da borda esquerda.',
    },
  ],
} satisfies ChangelogEntry;
