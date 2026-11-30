import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-0911-inbox-email-person',
  date: '2026-11-30',
  title: {
    en: 'Inbox: who you are emailing, next to the thread',
    es: 'Inbox: con quién te escribís, al lado del correo',
    pt: 'Inbox: com quem você troca e-mails, ao lado da conversa',
  },
  items: [
    {
      product: 'inbox',
      en: 'The person button in an email thread opens a panel about the other person: their address (a click copies it), their company (name, what it does, size and city, read from its website, with the company links), the LinkedIn, X, GitHub or Calendly links and the phone number from the signature of the emails they sent you, how many emails went each way and since when, and your other threads with them. Opening one of those threads keeps the panel in view. The phone number opens a WhatsApp chat when you have WhatsApp connected. Notes and CRM tabs work as in a WhatsApp chat, and the CRM tab suggests the contacts with the same email address. Apart from the company website, everything comes from your own mail.',
      es: 'El botón de la persona en un hilo de correo abre un panel sobre la otra persona: su dirección (un clic la copia), su empresa (nombre, a qué se dedica, tamaño y ciudad, leídos de su sitio web, con los links de la empresa), los links de LinkedIn, X, GitHub o Calendly y el teléfono de la firma de los correos que te mandó, cuántos correos fueron para cada lado y desde cuándo, y tus otros hilos con ella. Abrir uno de esos hilos deja el panel a la vista. El teléfono abre un chat de WhatsApp si tenés WhatsApp conectado. Las pestañas Notas y CRM funcionan como en un chat de WhatsApp, y la de CRM sugiere los contactos con la misma dirección de correo. Salvo el sitio de la empresa, todo sale de tus propios correos.',
      pt: 'O botão da pessoa em uma conversa de e-mail abre um painel sobre a outra pessoa: o endereço (um clique copia), a empresa (nome, o que faz, tamanho e cidade, lidos do site, com os links da empresa), os links de LinkedIn, X, GitHub ou Calendly e o telefone da assinatura dos e-mails que ela te enviou, quantos e-mails foram para cada lado e desde quando, e suas outras conversas com ela. Abrir uma dessas conversas deixa o painel à vista. O telefone abre uma conversa no WhatsApp se você tiver o WhatsApp conectado. As abas Notas e CRM funcionam como em uma conversa do WhatsApp, e a de CRM sugere os contatos com o mesmo endereço de e-mail. Fora o site da empresa, tudo sai dos seus próprios e-mails.',
    },
  ],
} satisfies ChangelogEntry;
