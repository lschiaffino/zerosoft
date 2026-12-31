import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-crm-email-body-images',
  date: '2026-12-26',
  title: {
    en: 'CRM: images inside the body of an email',
    es: 'CRM: imágenes dentro del cuerpo de un email',
    pt: 'CRM: imagens dentro do corpo de um email',
  },
  items: [
    {
      product: 'crm',
      en: 'The email composer on a contact, company, deal or ticket takes images in the body: paste one, drop it or use Insert image (PNG, JPG, GIF or WebP, up to 1 MB each and 5 per email). The image travels inside the email, so the person who receives it sees it without opening a link, and it stays in the thread on the record.',
      es: 'El composer de email de un contacto, una empresa, un deal o un ticket acepta imágenes en el cuerpo: pegá una, soltala o usá Insertar imagen (PNG, JPG, GIF o WebP, de hasta 1 MB cada una y 5 por email). La imagen viaja dentro del email, así que quien lo recibe la ve sin abrir un link, y queda en el hilo de la ficha.',
      pt: 'O editor de email de um contato, uma empresa, um negócio ou um ticket aceita imagens no corpo: cole uma, solte ou use Inserir imagem (PNG, JPG, GIF ou WebP, de até 1 MB cada e 5 por email). A imagem vai dentro do email, então quem recebe a vê sem abrir um link, e ela fica na conversa do registro.',
    },
    {
      product: 'crm',
      en: 'An image in an email belongs to the record it was written from: in the app, only people who can see that record can open it.',
      es: 'Una imagen de un email es del registro desde el que lo escribiste: en la app la abre solo quien puede ver ese registro.',
      pt: 'Uma imagem de um email pertence ao registro de onde ele foi escrito: no app, só quem pode ver esse registro consegue abri-la.',
    },
  ],
} satisfies ChangelogEntry;
