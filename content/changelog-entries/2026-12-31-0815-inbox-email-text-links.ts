import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-0815-inbox-email-text-links',
  date: '2026-12-31',
  title: {
    en: 'Inbox: links in plain-text emails open the right page',
    es: 'Inbox: los links de los correos en texto abren la página correcta',
    pt: 'Inbox: os links dos e-mails em texto abrem a página certa',
  },
  items: [
    {
      product: 'inbox',
      en: 'Links in plain-text emails, and in the text view of formatted ones, now end where WhatsApp chats end them. A link written as <https://…> no longer takes the ">" with it, a Wikipedia link ending in ")" keeps it, and a closing curly quote, "…" or an emoji right after a link stays out of it. File names like "logo@2x.png" are no longer email links, and links in the quoted text (Show quoted text) can be clicked too.',
      es: 'Los links de los correos en texto, y de la vista en texto de los que tienen formato, ahora terminan donde terminan en los chats de WhatsApp. Un link escrito como <https://…> ya no se lleva el ">", un link de Wikipedia que termina en ")" lo conserva, y una comilla tipográfica, "…" o un emoji pegados al link quedan afuera. Los nombres de archivo como "logo@2x.png" ya no son links de mail, y los links del texto citado (Ver texto citado) también se pueden abrir.',
      pt: 'Os links dos e-mails em texto, e da visualização em texto dos que têm formatação, agora terminam onde terminam nas conversas do WhatsApp. Um link escrito como <https://…> não leva mais o ">", um link da Wikipédia que termina em ")" o mantém, e uma aspa curva, "…" ou um emoji colados no link ficam de fora. Nomes de arquivo como "logo@2x.png" não são mais links de e-mail, e os links do texto citado (Ver texto citado) também podem ser abertos.',
    },
  ],
} satisfies ChangelogEntry;
