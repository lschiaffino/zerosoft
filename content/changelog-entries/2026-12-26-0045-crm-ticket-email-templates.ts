import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-crm-ticket-email-templates',
  date: '2026-12-26',
  title: {
    en: 'CRM: templates and snippets in emails sent from a ticket',
    es: 'CRM: plantillas y snippets en los emails que mandás desde un ticket',
    pt: 'CRM: modelos e snippets nos emails enviados de um ticket',
  },
  items: [
    {
      product: 'crm',
      en: 'The email composer on a ticket now has the same tools as the one on a contact: insert a template or a snippet (variables are filled with the contact you are writing to), draft with AI and choose whether to track opens and clicks.',
      es: 'El composer de email de un ticket ahora tiene las mismas herramientas que el de un contacto: insertá una plantilla o un snippet (las variables se completan con el contacto al que le escribís), armá un borrador con IA y elegí si seguir aperturas y clics.',
      pt: 'O editor de email de um ticket agora tem as mesmas ferramentas do de um contato: insira um modelo ou um snippet (as variáveis são preenchidas com o contato para quem você escreve), faça um rascunho com IA e escolha se quer rastrear aberturas e cliques.',
    },
  ],
} satisfies ChangelogEntry;
