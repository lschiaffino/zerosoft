import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-crm-recent-records',
  date: '2026-12-31',
  title: {
    en: 'CRM: ⌘K shows the records you opened recently',
    es: 'CRM: ⌘K muestra los registros que abriste hace poco',
    pt: 'CRM: ⌘K mostra os registros que você abriu recentemente',
  },
  items: [
    {
      product: 'crm',
      en: 'Press ⌘K inside the CRM without typing and the contacts, companies and deals you opened last are at the top under Recently viewed, newest first, with their type and email, domain or amount. It counts every record you open, from a list, the board, a link or search, and Enter takes you back to it. The list stays in your browser, and records you can no longer see, or that were deleted, are left out.',
      es: 'Apretá ⌘K dentro del CRM sin escribir y los contactos, empresas y deals que abriste último aparecen arriba, en Vistos hace poco, del más nuevo al más viejo, con su tipo y el email, el dominio o el monto. Cuenta cada registro que abrís, desde una lista, el tablero, un link o la búsqueda, y Enter te lleva de vuelta. La lista queda en tu navegador, y lo que ya no podés ver o se borró no aparece.',
      pt: 'Aperte ⌘K dentro do CRM sem digitar e os contatos, empresas e negócios que você abriu por último aparecem no topo, em Vistos recentemente, do mais novo ao mais antigo, com o tipo e o email, o domínio ou o valor. Conta cada registro que você abre, de uma lista, do quadro, de um link ou da busca, e Enter leva você de volta. A lista fica no seu navegador, e o que você não pode mais ver ou foi excluído não aparece.',
    },
  ],
} satisfies ChangelogEntry;
