import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-03-pulse-filter-multi-value',
  date: '2026-12-03',
  title: {
    en: 'Pulse filters take several values',
    es: 'Los filtros de Pulse aceptan varios valores',
    pt: 'Os filtros do Pulse aceitam vários valores',
  },
  items: [
    {
      product: 'pulse',
      en: 'An equals filter can now hold up to 50 values and matches any of them; doesn\'t equal leaves out all of them. Type a value and press Enter to add the next one, or paste a list with one value per line. Remove a value with its button or with Backspace. It works in insights, dashboards, cohorts, feature flag release conditions and survey targeting, so a flag can target three plans at once without three release groups.',
      es: 'Un filtro de es igual a ahora lleva hasta 50 valores y coincide con cualquiera; no es igual a deja afuera a todos. Escribí un valor y apretá Enter para sumar el siguiente, o pegá una lista con un valor por línea. Un valor se quita con su botón o con Backspace. Funciona en insights, tableros, cohortes, condiciones de release de los feature flags y segmentación de encuestas, así que un flag apunta a tres planes a la vez sin tres grupos de release.',
      pt: 'Um filtro de é igual a agora leva até 50 valores e corresponde a qualquer um; não é igual a deixa todos de fora. Digite um valor e aperte Enter para adicionar o próximo, ou cole uma lista com um valor por linha. Um valor sai pelo botão dele ou com Backspace. Funciona em insights, painéis, coortes, condições de release dos feature flags e segmentação de pesquisas, então um flag mira três planos de uma vez sem três grupos de release.',
    },
  ],
} satisfies ChangelogEntry;
