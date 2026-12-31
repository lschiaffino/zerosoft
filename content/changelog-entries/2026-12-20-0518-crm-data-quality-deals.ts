import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-0518-crm-data-quality-deals',
  date: '2026-12-20',
  title: {
    en: 'CRM: data quality checks deals and custom properties',
    es: 'CRM: calidad de datos revisa deals y propiedades propias',
    pt: 'CRM: qualidade de dados verifica negócios e propriedades próprias',
  },
  items: [
    {
      product: 'crm',
      en: 'CRM › Data quality now looks at deals too: open deals whose close date has passed, open deals with no contact or company, and deal names with extra spaces. It also checks the values of custom properties on contacts, companies and deals: extra spaces (fixed for one record or all at once, like the rest), dropdown values that are no longer one of the options, and numbers, dates, URLs or phone numbers that are not one. What has to be fixed by hand links to the record.',
      es: 'CRM › Calidad de datos ahora también mira los deals: los abiertos con la fecha de cierre ya pasada, los abiertos sin ningún contacto ni empresa y los nombres con espacios de más. También revisa los valores de las propiedades propias de contactos, empresas y deals: espacios de más (se corrigen en un registro o en todos, como lo demás), valores de una lista que ya no están entre sus opciones, y números, fechas, URLs o teléfonos que no lo son. Lo que se corrige a mano lleva a la ficha del registro.',
      pt: 'CRM › Qualidade de dados agora também olha os negócios: os abertos com a data de fechamento já passada, os abertos sem nenhum contato nem empresa e os nomes com espaços a mais. Também verifica os valores das propriedades próprias de contatos, empresas e negócios: espaços a mais (corrigidos em um registro ou em todos, como o resto), valores de uma lista que não estão mais entre suas opções, e números, datas, URLs ou telefones que não são. O que se corrige à mão leva à página do registro.',
    },
  ],
} satisfies ChangelogEntry;
