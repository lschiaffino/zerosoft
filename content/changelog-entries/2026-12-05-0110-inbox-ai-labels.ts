import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-0110-inbox-ai-labels',
  date: '2026-12-05',
  title: {
    en: 'Inbox: folders that sort your email with AI',
    es: 'Inbox: carpetas que ordenan tu correo con IA',
    pt: 'Inbox: pastas que organizam seu e-mail com IA',
  },
  items: [
    {
      product: 'inbox',
      en: 'Give a folder a description like "Invoices and receipts from suppliers" and AI puts new emails that fit in it, a minute or so after they arrive. Each folder can also skip the inbox (the email is archived, in Gmail too, and stays in the folder) or mark the email as read. Folders now show on each email in the list. Take an email out of a folder by hand and AI won\'t put it back. If AI doesn\'t answer, the email stays in your inbox as usual.',
      es: 'Ponele a una carpeta una descripción como "Facturas y recibos de proveedores" y la IA pone ahí los correos nuevos que encajan, más o menos un minuto después de que llegan. Cada carpeta también puede saltear la bandeja (el correo se archiva, también en Gmail, y queda en la carpeta) o marcarlo como leído. Las carpetas ahora se ven en cada correo de la lista. Si sacás un correo de una carpeta a mano, la IA no lo vuelve a poner. Si la IA no responde, el correo queda en la bandeja como siempre.',
      pt: 'Dê a uma pasta uma descrição como "Faturas e recibos de fornecedores" e a IA coloca ali os e-mails novos que se encaixam, mais ou menos um minuto depois que chegam. Cada pasta também pode pular a caixa de entrada (o e-mail é arquivado, no Gmail também, e fica na pasta) ou marcá-lo como lido. As pastas agora aparecem em cada e-mail da lista. Se você tirar um e-mail de uma pasta à mão, a IA não o coloca de volta. Se a IA não responder, o e-mail fica na caixa de entrada como sempre.',
    },
  ],
} satisfies ChangelogEntry;
