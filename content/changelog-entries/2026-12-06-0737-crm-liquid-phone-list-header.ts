import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-0737-crm-liquid-phone-list-header',
  date: '2026-12-06',
  title: {
    en: 'CRM: clean list header on the phone in the Liquid look',
    es: 'CRM: cabecera de las listas limpia en el teléfono con el aspecto Líquido',
    pt: 'CRM: cabeçalho das listas limpo no celular com o visual Líquido',
  },
  items: [
    {
      product: 'crm',
      en: 'On the phone, with the Liquid look, CRM lists (contacts, companies, deals, tasks) showed a solid white or black block next to the select-all checkbox and behind the checkbox of each row. Now the glass shows through, like in the rest of the list.',
      es: 'En el teléfono, con el aspecto Líquido, las listas del CRM (contactos, empresas, negocios, tareas) mostraban un bloque blanco o negro al lado de la casilla para elegir todas y detrás de la casilla de cada fila. Ahora se ve el vidrio de atrás, como en el resto de la lista.',
      pt: 'No celular, com o visual Líquido, as listas do CRM (contatos, empresas, negócios, tarefas) mostravam um bloco branco ou preto ao lado da caixa para selecionar todas e atrás da caixa de cada linha. Agora aparece o vidro de trás, como no resto da lista.',
    },
  ],
} satisfies ChangelogEntry;
