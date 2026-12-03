import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-03-pulse-filter-operators',
  date: '2026-12-03',
  title: {
    en: 'Pulse filters: starts with, ends with, between and more',
    es: 'Filtros de Pulse: empieza con, termina con, entre y más',
    pt: 'Filtros do Pulse: começa com, termina com, entre e mais',
  },
  items: [
    {
      product: 'pulse',
      en: 'Property filters have six new operators: starts with, ends with, at least, at most, between and not between. Between takes a minimum and a maximum, in either order, and marks a value that is not a number. They work in insights, dashboards, cohorts, feature flag release conditions and survey targeting. A flag can now target, for example, accounts with 10 to 50 seats, or emails that end with your domain.',
      es: 'Los filtros por propiedad suman seis operadores: empieza con, termina con, mayor o igual, menor o igual, entre y no entre. Entre lleva un mínimo y un máximo, en cualquier orden, y marca el valor que no es un número. Funcionan en insights, tableros, cohortes, condiciones de release de los feature flags y segmentación de encuestas. Un flag ahora puede apuntar, por ejemplo, a cuentas de 10 a 50 asientos o a emails que terminan con tu dominio.',
      pt: 'Os filtros por propriedade ganham seis operadores: começa com, termina com, maior ou igual, menor ou igual, entre e não entre. Entre leva um mínimo e um máximo, em qualquer ordem, e marca o valor que não é um número. Funcionam em insights, painéis, coortes, condições de release dos feature flags e segmentação de pesquisas. Um flag agora pode mirar, por exemplo, contas de 10 a 50 assentos ou emails que terminam com o seu domínio.',
    },
  ],
} satisfies ChangelogEntry;
