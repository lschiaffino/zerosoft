import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-1450-send-contacts',
  date: '2026-12-26',
  title: {
    en: 'Send: a Contacts page with everyone who opened your links',
    es: 'Send: una página de Contactos con cada persona que abrió tus links',
    pt: 'Send: uma página de Contatos com cada pessoa que abriu seus links',
  },
  items: [
    {
      product: 'send',
      en: 'Send > Contacts lists every email that opened a link, across all documents and spaces: documents opened, visits, total time and last visit, with search by email. Each contact has a page with the documents they opened (visits, time, how much they read) and their latest 100 visits, plus a link to the CRM contact when the email was verified. In a document\'s activity, the email opens that page. You only see visits to documents you can open.',
      es: 'Send > Contactos lista cada email que abrió un link, en todos los documentos y espacios: documentos abiertos, visitas, tiempo total y última visita, con búsqueda por email. Cada contacto tiene una página con los documentos que abrió (visitas, tiempo, cuánto leyó) y sus últimas 100 visitas, más un link al contacto del CRM si el email se verificó. En la actividad de un documento, el email abre esa página. Solo ves las visitas a documentos que podés abrir.',
      pt: 'Send > Contatos lista cada email que abriu um link, em todos os documentos e espaços: documentos abertos, visitas, tempo total e última visita, com busca por email. Cada contato tem uma página com os documentos que abriu (visitas, tempo, quanto leu) e as últimas 100 visitas, mais um link para o contato do CRM quando o email foi verificado. Na atividade de um documento, o email abre essa página. Você só vê as visitas a documentos que pode abrir.',
    },
  ],
} satisfies ChangelogEntry;
