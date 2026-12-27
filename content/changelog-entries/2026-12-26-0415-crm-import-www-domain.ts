import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0415-crm-import-www-domain',
  date: '2026-12-26',
  title: {
    en: 'CRM: importing no longer duplicates a company saved with "www."',
    es: 'CRM: importar ya no duplica una empresa guardada con "www."',
    pt: 'CRM: importar não duplica mais uma empresa salva com "www."',
  },
  items: [
    {
      product: 'crm',
      en: 'If a company was saved with a domain like www.acme.com, importing contacts or companies with acme.com used to create a second company. The import now treats both as the same company: contacts are linked to it and company rows update it.',
      es: 'Si una empresa estaba guardada con un dominio como www.acme.com, importar contactos o empresas con acme.com creaba una segunda empresa. Ahora el import las toma como la misma: los contactos quedan vinculados a ella y las filas de empresas la actualizan.',
      pt: 'Se uma empresa estava salva com um domínio como www.acme.com, importar contatos ou empresas com acme.com criava uma segunda empresa. Agora a importação trata as duas como a mesma: os contatos ficam vinculados a ela e as linhas de empresas a atualizam.',
    },
  ],
} satisfies ChangelogEntry;
