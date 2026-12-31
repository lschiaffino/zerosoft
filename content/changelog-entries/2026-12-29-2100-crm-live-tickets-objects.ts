import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-crm-live-tickets-objects',
  date: '2026-12-29',
  title: {
    en: 'CRM: tickets and custom objects update on their own',
    es: 'CRM: los tickets y los objetos propios se actualizan solos',
    pt: 'CRM: tickets e objetos personalizados se atualizam sozinhos',
  },
  items: [
    {
      product: 'crm',
      en: 'The tickets table and board, a ticket page, the list of a custom object and the page of one of its records now refresh within a few seconds when a teammate or an integration changes something, like contacts, companies, deals and leads already did. A ticket moved by someone else changes column on your board. If someone deletes the record you have open, a notice offers the way back instead of an error. Only what you can see counts: a record outside your visibility or a hidden property never triggers a refresh.',
      es: 'La tabla y el board de tickets, la ficha de un ticket, el listado de un objeto propio y la ficha de uno de sus registros ahora se refrescan en unos segundos cuando un compañero o una integración cambia algo, como ya pasaba con contactos, empresas, deals y leads. Un ticket que movió otra persona cambia de columna en tu board. Si alguien borra el registro que tenés abierto, un aviso ofrece la vuelta en vez de un error. Solo cuenta lo que ves: un registro fuera de tu visibilidad o una propiedad oculta nunca dispara un refresco.',
      pt: 'A tabela e o quadro de tickets, a página de um ticket, a lista de um objeto personalizado e a página de um dos seus registros agora se atualizam em poucos segundos quando um colega ou uma integração muda algo, como já acontecia com contatos, empresas, negócios e leads. Um ticket movido por outra pessoa muda de coluna no seu quadro. Se alguém excluir o registro que você tem aberto, um aviso oferece o caminho de volta em vez de um erro. Só conta o que você vê: um registro fora da sua visibilidade ou uma propriedade oculta nunca dispara uma atualização.',
    },
  ],
} satisfies ChangelogEntry;
