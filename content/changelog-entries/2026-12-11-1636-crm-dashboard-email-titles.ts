import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-1636-crm-dashboard-email-titles',
  date: '2026-12-11',
  title: {
    en: 'CRM: dashboard emails show the report names again',
    es: 'CRM: los emails de dashboards vuelven a mostrar el nombre de cada reporte',
    pt: 'CRM: os emails de dashboards voltam a mostrar o nome de cada relatório',
  },
  items: [
    {
      product: 'crm',
      en: 'Scheduled dashboard emails showed internal codes such as "crm.dash.reports.revenue_won_kpi.name" instead of each report name, and the same for "No data" and the comparison with the previous period. They now come in the language of each recipient (English, Spanish or Portuguese).',
      es: 'Los envíos programados de un dashboard mostraban códigos internos como "crm.dash.reports.revenue_won_kpi.name" en lugar del nombre de cada reporte, y lo mismo con "Sin datos" y la comparación con el período anterior. Ahora llegan en el idioma de cada destinatario (inglés, español o portugués).',
      pt: 'Os envios agendados de um dashboard mostravam códigos internos como "crm.dash.reports.revenue_won_kpi.name" no lugar do nome de cada relatório, e o mesmo com "Sem dados" e a comparação com o período anterior. Agora chegam no idioma de cada destinatário (inglês, espanhol ou português).',
    },
  ],
} satisfies ChangelogEntry;
