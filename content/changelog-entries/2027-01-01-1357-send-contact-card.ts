import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-1357-send-contact-card',
  date: '2027-01-01',
  title: {
    en: 'Send: a contact card on your links',
    es: 'Send: una tarjeta de contacto en tus links',
    pt: 'Send: um cartão de contato nos seus links',
  },
  items: [
    {
      product: 'send',
      en: 'In Send settings, each person can turn on a contact card with a title, phone, LinkedIn profile and, if they want, their email. Whoever opens one of their links sees a Contact button in the viewer, after the link\'s steps, and can write, call or open the profile from there. The email comes with the document\'s name as the subject.',
      es: 'En los ajustes de Send, cada persona puede prender una tarjeta de contacto con cargo, teléfono, perfil de LinkedIn y, si quiere, su email. Quien abre uno de sus links ve un botón Contacto en el visor, después de los pasos del link, y desde ahí escribe, llama o abre el perfil. El email sale con el nombre del documento como asunto.',
      pt: 'Nos ajustes do Send, cada pessoa pode ligar um cartão de contato com cargo, telefone, perfil do LinkedIn e, se quiser, seu email. Quem abre um dos seus links vê um botão Contato no visor, depois das etapas do link, e dali escreve, liga ou abre o perfil. O email sai com o nome do documento como assunto.',
    },
  ],
} satisfies ChangelogEntry;
