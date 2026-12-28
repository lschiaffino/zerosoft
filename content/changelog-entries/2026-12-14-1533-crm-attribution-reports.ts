import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-1533-crm-attribution-reports',
  date: '2026-12-14',
  title: {
    en: 'CRM: attribution reports',
    es: 'CRM: reportes de atribución',
    pt: 'CRM: relatórios de atribuição',
  },
  items: [
    {
      product: 'crm',
      en: 'Reports has a new Attribution tab, like the one in HubSpot. It shows which sources, campaigns and forms brought in the contacts and deals created in a period, and how the revenue of the deals won splits across them. Pick a model (first touch, last touch, linear, U-shaped or time decay) and compare all five in one table. Touchpoints are form submissions with their UTM parameters and referrer; a contact or deal without any counts once with its source.',
      es: 'Reportes tiene una pestaña nueva, Atribución, como la de HubSpot. Muestra qué fuentes, campañas y formularios trajeron los contactos y deals creados en un período, y cómo se reparte entre ellos el revenue de los deals ganados. Elegís un modelo (primer toque, último toque, lineal, en U o decaimiento temporal) y comparás los cinco en una tabla. Los puntos de contacto son los envíos de formularios con sus parámetros UTM y el referrer; un contacto o deal sin ninguno cuenta una vez con su fuente.',
      pt: 'Relatórios tem uma aba nova, Atribuição, como a do HubSpot. Ela mostra quais fontes, campanhas e formulários trouxeram os contatos e negócios criados num período, e como a receita dos negócios ganhos se divide entre eles. Você escolhe um modelo (primeiro toque, último toque, linear, em U ou decaimento temporal) e compara os cinco numa tabela. Os pontos de contato são os envios de formulários com seus parâmetros UTM e o referrer; um contato ou negócio sem nenhum conta uma vez com sua fonte.',
    },
  ],
} satisfies ChangelogEntry;
