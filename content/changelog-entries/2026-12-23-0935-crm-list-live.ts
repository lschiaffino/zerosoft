import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-0935-crm-list-live',
  date: '2026-12-23',
  title: {
    en: 'CRM: list pages update on their own',
    es: 'CRM: las páginas de las listas se actualizan solas',
    pt: 'CRM: as páginas das listas se atualizam sozinhas',
  },
  items: [
    {
      product: 'crm',
      en: 'With a static or active list open, its members update within a few seconds when a teammate adds or removes one, edits one, or a record starts matching the filter, without reloading. Only records you can see count.',
      es: 'Con una lista estática o activa abierta, sus miembros se actualizan en unos segundos cuando un compañero suma o saca uno, edita uno, o un registro pasa a cumplir el filtro, sin recargar. Solo cuentan los registros que ves.',
      pt: 'Com uma lista estática ou ativa aberta, os membros se atualizam em poucos segundos quando um colega adiciona ou remove um, edita um, ou um registro passa a cumprir o filtro, sem recarregar. Só contam os registros que você vê.',
    },
  ],
} satisfies ChangelogEntry;
