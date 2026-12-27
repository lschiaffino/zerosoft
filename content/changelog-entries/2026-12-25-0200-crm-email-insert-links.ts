import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-crm-email-insert-links',
  date: '2026-12-25',
  title: {
    en: 'CRM: insert a meeting link or a document into an email',
    es: 'CRM: insertá un link de agenda o un documento en un email',
    pt: 'CRM: insira um link de agenda ou um documento em um email',
  },
  items: [
    {
      product: 'crm',
      en: 'The email composer on a contact, company or deal has Insert link. It lists your active meeting types from Cal and the documents in the CRM library: pick one and the link goes into the body with its name as the text. A meeting link opens your public booking page; a document link is the tracked one for that contact, so you see when they open it.',
      es: 'El composer de email de un contacto, una empresa o un deal tiene Insertar link. Lista tus tipos de reunión activos de Cal y los documentos de la biblioteca del CRM: elegís uno y el link entra en el cuerpo con su nombre como texto. Un link de agenda abre tu página pública de reservas; el de un documento es el link con seguimiento de ese contacto, así ves cuándo lo abre.',
      pt: 'O compositor de email de um contato, uma empresa ou um negócio tem Inserir link. Ele lista seus tipos de reunião ativos do Cal e os documentos da biblioteca do CRM: escolha um e o link entra no corpo com o nome como texto. Um link de agenda abre sua página pública de agendamento; o de um documento é o link rastreado daquele contato, então você vê quando ele abre.',
    },
  ],
} satisfies ChangelogEntry;
