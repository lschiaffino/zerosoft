import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-0348-crm-option-builtin-names',
  date: '2026-11-29',
  title: {
    en: 'CRM: custom options can no longer reuse a built-in name',
    es: 'CRM: una opción propia ya no puede repetir un nombre de fábrica',
    pt: 'CRM: uma opção própria não pode mais repetir um nome padrão',
  },
  items: [
    {
      product: 'crm',
      en: 'In Settings › Data, a custom lifecycle stage, lead status or deal type can no longer be named like a built-in option in any language (for example Customer, Cliente or Oportunidade), ignoring case and accents. Two options with the same name confused the AI assistant, imports and filters.',
      es: 'En Ajustes › Datos, una etapa de lifecycle, un estado de lead o un tipo de deal propio ya no puede llamarse como una opción de fábrica en ningún idioma (por ejemplo Customer, Cliente u Oportunidade), sin importar mayúsculas ni acentos. Dos opciones con el mismo nombre confundían al asistente de IA, a los imports y a los filtros.',
      pt: 'Em Ajustes › Dados, um estágio de lifecycle, status de lead ou tipo de negócio próprio não pode mais ter o nome de uma opção padrão em nenhum idioma (por exemplo Customer, Cliente ou Oportunidade), ignorando maiúsculas e acentos. Duas opções com o mesmo nome confundiam o assistente de IA, as importações e os filtros.',
    },
  ],
} satisfies ChangelogEntry;
