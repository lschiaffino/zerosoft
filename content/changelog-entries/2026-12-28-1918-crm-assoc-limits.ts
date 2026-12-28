import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-crm-assoc-limits',
  date: '2026-12-28',
  title: {
    en: 'CRM: association limits per pair of objects',
    es: 'CRM: límites de asociaciones por par de objetos',
    pt: 'CRM: limites de associações por par de objetos',
  },
  items: [
    {
      product: 'crm',
      en: 'Admins can cap how many records of one object a record can have, like one company per deal or one lead per contact, under Association limits in CRM › Settings › Data. Record pages, previews and the API refuse a new association past the limit and say why. Records that already had more keep them.',
      es: 'Los admins pueden poner un tope a cuántos registros de un objeto puede tener un registro, como una empresa por deal o un lead por contacto, en Límites de asociaciones de CRM › Ajustes › Datos. Las fichas, las vistas previas y la API rechazan una asociación nueva que se pasa y dicen por qué. Los registros que ya tenían más se quedan con ellos.',
      pt: 'Os admins podem definir quantos registros de um objeto um registro pode ter, como uma empresa por negócio ou um lead por contato, em Limites de associações de CRM › Configurações › Dados. As páginas, as pré-visualizações e a API recusam uma associação nova acima do limite e dizem por quê. Os registros que já tinham mais ficam com eles.',
    },
  ],
} satisfies ChangelogEntry;
