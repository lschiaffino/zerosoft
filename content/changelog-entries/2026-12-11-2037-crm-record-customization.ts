import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-2037-crm-record-customization',
  date: '2026-12-11',
  title: {
    en: 'CRM: admins arrange the record page, per team',
    es: 'CRM: los admins arman la ficha de registro, por equipo',
    pt: 'CRM: os admins organizam a página do registro, por equipe',
  },
  items: [
    {
      product: 'crm',
      en: 'In CRM › Settings › Data › Record page, admins choose for contacts, companies and deals which cards go in the left and right columns of the record, in what order, which ones are hidden and which properties the About card shows. Besides the default view they can add views for sales teams: each person sees the first view that includes one of their teams. Default properties left out of About move to an Other properties card, and a property hidden for someone never shows on their record.',
      es: 'En CRM › Ajustes › Datos › Ficha de registro, los admins eligen para contactos, empresas y deals qué tarjetas van en la columna izquierda y en la derecha de la ficha, en qué orden, cuáles se ocultan y qué propiedades muestra Acerca de. Además de la vista por defecto pueden sumar vistas para equipos de ventas: cada persona ve la primera vista que incluye a uno de sus equipos. Las propiedades de fábrica que salen de Acerca de pasan a la tarjeta Otras propiedades, y una propiedad oculta para alguien nunca aparece en su ficha.',
      pt: 'Em CRM › Configurações › Dados › Página do registro, os admins escolhem para contatos, empresas e negócios quais cartões vão na coluna esquerda e na direita do registro, em que ordem, quais ficam ocultos e quais propriedades o cartão Sobre mostra. Além da visualização padrão, podem adicionar visualizações para equipes de vendas: cada pessoa vê a primeira visualização que inclui uma das suas equipes. As propriedades padrão que saem de Sobre vão para o cartão Outras propriedades, e uma propriedade oculta para alguém nunca aparece no seu registro.',
    },
  ],
} satisfies ChangelogEntry;
