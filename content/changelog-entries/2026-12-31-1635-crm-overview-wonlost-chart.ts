import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-crm-overview-wonlost-chart',
  date: '2026-12-31',
  title: {
    en: 'CRM: a readable Won vs lost chart on the Overview',
    es: 'CRM: el gráfico de ganados y perdidos del Resumen se lee bien',
    pt: 'CRM: o gráfico de ganhos e perdidos da Visão geral fica legível',
  },
  items: [
    {
      product: 'crm',
      en: 'On the CRM Overview, the Won vs lost chart is now drawn at the size of its panel, so the months and counts on the axes are full size at any width instead of shrinking to tiny text. The scale stops just above your busiest month, and if no deal was won or lost in the last 6 months the panel says so instead of showing an empty grid.',
      es: 'En el Resumen del CRM, el gráfico de ganados y perdidos ahora se dibuja al tamaño de su panel: los meses y los números de los ejes se leen a tamaño normal en cualquier ancho, en vez de achicarse hasta ser letra diminuta. La escala termina justo arriba de tu mes con más deals, y si en los últimos 6 meses no ganaste ni perdiste ningún deal, el panel lo dice en vez de mostrar una grilla vacía.',
      pt: 'Na Visão geral do CRM, o gráfico de ganhos e perdidos agora é desenhado no tamanho do painel: os meses e os números dos eixos ficam em tamanho normal em qualquer largura, em vez de encolher até virar letra minúscula. A escala termina logo acima do seu mês com mais negócios, e se nenhum negócio foi ganho ou perdido nos últimos 6 meses o painel diz isso em vez de mostrar uma grade vazia.',
    },
  ],
} satisfies ChangelogEntry;
