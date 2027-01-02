import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-0356-docs-find-match-case',
  date: '2027-01-02',
  title: {
    en: 'Docs: match case when you find and replace',
    es: 'Docs: distinguí mayúsculas al buscar y reemplazar',
    pt: 'Docs: diferencie maiúsculas ao buscar e substituir',
  },
  items: [
    {
      product: 'docs',
      en: 'The find bar (Cmd+F) has an Aa button. Turn it on and find only counts text written with the same capitals, so "ACME" skips "Acme" and "acme". Replace and Replace all follow it too. Accents are still ignored, and turning it off goes back to the usual search.',
      es: 'La barra de búsqueda (Cmd+F) tiene un botón Aa. Prendelo y la búsqueda solo cuenta el texto escrito con las mismas mayúsculas: "ACME" saltea "Acme" y "acme". Reemplazar y Reemplazar todo también lo respetan. Las tildes se siguen ignorando, y al apagarlo vuelve la búsqueda de siempre.',
      pt: 'A barra de busca (Cmd+F) tem um botão Aa. Ative e a busca só conta o texto escrito com as mesmas maiúsculas: "ACME" pula "Acme" e "acme". Substituir e Substituir tudo também seguem isso. Os acentos continuam sendo ignorados, e ao desativar volta a busca de sempre.',
    },
  ],
} satisfies ChangelogEntry;
