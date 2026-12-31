import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-1617-crm-deals-one-word-es',
  date: '2026-12-30',
  title: {
    en: 'CRM: one word for deals in Spanish',
    es: 'CRM: "deals" en todas partes',
    pt: 'CRM: uma palavra só para deals em espanhol',
  },
  items: [
    {
      product: 'crm',
      en: 'In Spanish, the CRM says "deals", but the home page, recent items and the API key permissions said "negocios" for the same thing. They now say "deals" too.',
      es: 'El CRM dice "deals", pero el inicio, los recientes y los permisos de las API keys decían "negocios" para lo mismo. Ahora también dicen "deals".',
      pt: 'Em espanhol, o CRM diz "deals", mas o início, os itens recentes e as permissões das chaves de API diziam "negocios" para a mesma coisa. Agora também dizem "deals".',
    },
  ],
} satisfies ChangelogEntry;
