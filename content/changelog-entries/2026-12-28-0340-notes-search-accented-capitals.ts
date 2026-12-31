import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-0340-notes-search-accented-capitals',
  date: '2026-12-28',
  title: {
    en: 'Notes: intitle: and notebook: find accented capitals',
    es: 'Notes: intitle: y notebook: encuentran mayúsculas con acento',
    pt: 'Notes: intitle: e notebook: encontram maiúsculas com acento',
  },
  items: [
    {
      product: 'notes',
      en: 'Searching with intitle:índice now finds a note titled "Índice", and notebook:"área legal" finds the "Área legal" notebook. Before, upper and lower case only matched for letters without accents.',
      es: 'Buscar intitle:índice ahora encuentra una nota que se llama "Índice", y notebook:"área legal" encuentra la libreta "Área legal". Antes, mayúsculas y minúsculas solo coincidían en letras sin acento.',
      pt: 'Buscar intitle:índice agora encontra uma nota chamada "Índice", e notebook:"área legal" encontra o caderno "Área legal". Antes, maiúsculas e minúsculas só coincidiam em letras sem acento.',
    },
  ],
} satisfies ChangelogEntry;
