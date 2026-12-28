import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-0307-crm-record-middle-column',
  date: '2026-12-12',
  title: {
    en: 'CRM: admins arrange the middle column of the record page',
    es: 'CRM: los admins ordenan la columna del medio de la ficha',
    pt: 'CRM: os admins organizam a coluna do meio do registro',
  },
  items: [
    {
      product: 'crm',
      en: 'In CRM › Settings › Data › Record page, each view now also sets the middle column of contacts, companies and deals: which tab the record opens on (Overview or Activities) and which Overview cards show, in what order (highlights, recent communications, line items, quotes and the association summaries). Team views keep their own order.',
      es: 'En CRM › Ajustes › Datos › Ficha de registro, cada vista ahora también arma la columna del medio de contactos, empresas y deals: con qué pestaña abre la ficha (Resumen o Actividades) y qué tarjetas muestra el Resumen, en qué orden (datos destacados, comunicaciones recientes, líneas, cotizaciones y los resúmenes de asociaciones). Las vistas de equipo tienen su propio orden.',
      pt: 'Em CRM › Configurações › Dados › Página do registro, cada visualização agora também organiza a coluna do meio de contatos, empresas e negócios: em qual aba o registro abre (Visão geral ou Atividades) e quais cartões a Visão geral mostra, em que ordem (destaques, comunicações recentes, itens, orçamentos e os resumos de associações). As visualizações de equipe têm sua própria ordem.',
    },
  ],
} satisfies ChangelogEntry;
