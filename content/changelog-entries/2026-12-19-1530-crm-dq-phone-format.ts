import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-1530-crm-dq-phone-format',
  date: '2026-12-19',
  title: {
    en: 'CRM: phone numbers to international format by country',
    es: 'CRM: teléfonos al formato internacional según el país',
    pt: 'CRM: telefones no formato internacional conforme o país',
  },
  items: [
    {
      product: 'crm',
      en: 'Data quality finds phone numbers written without the country code on contacts and companies whose country is filled in (a contact without one uses its company’s) and suggests the international version: it adds the code, drops the leading 0, turns 00 into + and, in Argentina, writes mobiles with 15 as +54 9. Fix one or all of them; the change goes to property history. When the country is unknown or the number is ambiguous it suggests nothing.',
      es: 'Calidad de datos encuentra los teléfonos escritos sin el código de país en contactos y empresas que tienen el país cargado (un contacto sin país usa el de su empresa) y sugiere la versión internacional: suma el código, saca el 0 de adelante, pasa el 00 a + y, en Argentina, escribe los celulares con 15 como +54 9. Se corrige de a uno o todos juntos, y el cambio queda en el historial de la propiedad. Si no se sabe el país o el número es ambiguo, no sugiere nada.',
      pt: 'Qualidade de dados encontra os telefones escritos sem o código do país em contatos e empresas com o país preenchido (um contato sem país usa o da empresa dele) e sugere a versão internacional: adiciona o código, tira o 0 da frente, troca o 00 por + e, na Argentina, escreve os celulares com 15 como +54 9. Dá para corrigir um por um ou todos juntos, e a mudança fica no histórico da propriedade. Se o país não é conhecido ou o número é ambíguo, não sugere nada.',
    },
  ],
} satisfies ChangelogEntry;
