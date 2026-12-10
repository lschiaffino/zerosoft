import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-1528-analytics-sql-autocomplete',
  date: '2026-12-10',
  title: {
    en: 'Analytics: SQL autocomplete keeps up with fast typing',
    es: 'Analytics: el autocompletado de SQL sigue el ritmo al escribir rápido',
    pt: 'Analytics: o preenchimento automático de SQL acompanha a digitação rápida',
  },
  items: [
    {
      product: 'analytics',
      en: 'In the SQL editor, typing fast could leave the suggestion list a few keys behind, so Tab did not complete the word. And if you kept typing right after completing one, the cursor could jump back and mix the text. The list now follows what is in the field, and what you type after a completion goes right after it.',
      es: 'En el editor de SQL, al escribir rápido la lista de sugerencias podía quedar unas teclas atrás y Tab no completaba la palabra. Y si seguías escribiendo apenas completabas una, el cursor podía volver atrás y mezclar el texto. Ahora la lista sigue lo que hay en el campo y lo que escribís después de completar va justo después.',
      pt: 'No editor de SQL, ao digitar rápido a lista de sugestões podia ficar algumas teclas atrás e o Tab não completava a palavra. E se você continuava digitando logo depois de completar uma, o cursor podia voltar e misturar o texto. Agora a lista acompanha o que está no campo e o que você digita depois de completar vai logo depois.',
    },
  ],
} satisfies ChangelogEntry;
