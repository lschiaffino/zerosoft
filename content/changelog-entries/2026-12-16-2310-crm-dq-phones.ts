import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-2310-crm-dq-phones',
  date: '2026-12-16',
  title: {
    en: 'CRM data quality: phone numbers that are not a number',
    es: 'Calidad de datos del CRM: teléfonos que no son un número',
    pt: 'Qualidade de dados do CRM: telefones que não são um número',
  },
  items: [
    {
      product: 'crm',
      en: 'Data quality now checks the phone of contacts and companies. A phone with letters, or with fewer than 7 or more than 15 digits, shows up as Invalid phone, to fix by hand from the record. Extensions like ext. 12 or x12 are fine. Extra spaces in a phone are fixed with one click, like in names.',
      es: 'Calidad de datos ahora revisa el teléfono de contactos y empresas. Un teléfono con letras, o con menos de 7 o más de 15 dígitos, aparece como Teléfono inválido, para corregir a mano desde la ficha. Las extensiones como ext. 12 o x12 están bien. Los espacios de más en un teléfono se corrigen con un clic, como en los nombres.',
      pt: 'Qualidade de dados agora verifica o telefone de contatos e empresas. Um telefone com letras, ou com menos de 7 ou mais de 15 dígitos, aparece como Telefone inválido, para corrigir à mão pelo registro. Ramais como ext. 12 ou x12 estão certos. Espaços a mais em um telefone são corrigidos com um clique, como nos nomes.',
    },
  ],
} satisfies ChangelogEntry;
