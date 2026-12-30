import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-crm-object-assoc-limits',
  date: '2026-12-29',
  title: {
    en: 'CRM: association limits for custom objects',
    es: 'CRM: límites de asociaciones para objetos propios',
    pt: 'CRM: limites de associações para objetos próprios',
  },
  items: [
    {
      product: 'crm',
      en: 'Association limits in CRM › Settings › Data now cover custom objects: how many contacts, companies, deals, leads or tickets each record of a custom object can have, how many of those records each contact, company, deal, lead or ticket can have, and limits between two custom objects or within one. Record pages and the API refuse a new association past the limit; records that already had more keep them.',
      es: 'Los límites de asociaciones de CRM › Ajustes › Datos ahora cubren los objetos propios: cuántos contactos, empresas, deals, leads o tickets puede tener cada registro de un objeto propio, cuántos de esos registros puede tener cada contacto, empresa, deal, lead o ticket, y límites entre dos objetos propios o dentro de uno. Las fichas y la API rechazan una asociación nueva que se pasa del límite; los registros que ya tenían más se quedan con ellos.',
      pt: 'Os limites de associações de CRM › Configurações › Dados agora cobrem os objetos próprios: quantos contatos, empresas, negócios, leads ou tickets cada registro de um objeto próprio pode ter, quantos desses registros cada contato, empresa, negócio, lead ou ticket pode ter, e limites entre dois objetos próprios ou dentro de um. As páginas e a API recusam uma associação nova acima do limite; os registros que já tinham mais ficam com eles.',
    },
  ],
} satisfies ChangelogEntry;
