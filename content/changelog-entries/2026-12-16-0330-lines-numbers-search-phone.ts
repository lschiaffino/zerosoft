import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-0330-lines-numbers-search-phone',
  date: '2026-12-16',
  title: {
    en: 'Lines: searching numbers by name no longer brings lines by phone',
    es: 'Lines: buscar números por nombre ya no trae líneas por su teléfono',
    pt: 'Lines: buscar números pelo nome não traz mais linhas pelo telefone',
  },
  items: [
    {
      product: 'groups',
      en: 'In Settings › Numbers, a search with letters and digits, like "Sales 2", also brought every line with that digit in its phone. Now the phone is searched only when you type a phone number.',
      es: 'En Ajustes › Números, una búsqueda con letras y dígitos, como "Ventas 2", traía además cada línea con ese dígito en el teléfono. Ahora el teléfono se busca solo cuando escribís un número de teléfono.',
      pt: 'Em Configurações › Números, uma busca com letras e dígitos, como "Vendas 2", trazia também cada linha com esse dígito no telefone. Agora o telefone só é buscado quando você digita um número de telefone.',
    },
  ],
} satisfies ChangelogEntry;
