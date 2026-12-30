import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-crm-leads-tickets-undo-move',
  date: '2026-12-29',
  title: {
    en: 'CRM: undo a stage change on the leads and tickets boards',
    es: 'CRM: deshacer un cambio de etapa en los boards de leads y tickets',
    pt: 'CRM: desfazer uma mudança de etapa nos quadros de leads e tickets',
  },
  items: [
    {
      product: 'crm',
      en: 'The leads and tickets boards now work like the deal board: when you move a card to another open stage (dragging it or with Move to), a notice says where it went and offers Undo for 8 seconds. ⌘Z or Ctrl+Z works too. Undo puts the card back in the stage and spot it came from. Disqualifying a lead or closing a ticket still has its own way back.',
      es: 'Los boards de leads y de tickets ahora andan como el de deals: cuando pasás una tarjeta a otra etapa abierta (arrastrándola o con Mover a), un aviso te dice adónde fue y ofrece Deshacer durante 8 segundos. También anda ⌘Z o Ctrl+Z. Deshacer vuelve la tarjeta a la etapa y al lugar de donde salió. Descalificar un lead o cerrar un ticket sigue teniendo su propio camino de vuelta.',
      pt: 'Os quadros de leads e de tickets agora funcionam como o de negócios: quando você move um cartão para outra etapa aberta (arrastando ou com Mover para), um aviso diz para onde ele foi e oferece Desfazer por 8 segundos. ⌘Z ou Ctrl+Z também funcionam. Desfazer devolve o cartão à etapa e ao lugar de onde saiu. Desqualificar um lead ou fechar um ticket continua tendo o seu próprio caminho de volta.',
    },
  ],
} satisfies ChangelogEntry;
