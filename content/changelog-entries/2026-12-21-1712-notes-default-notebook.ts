import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-1712-notes-default-notebook',
  date: '2026-12-21',
  title: {
    en: 'Notes: a default notebook for new notes, clips and emails',
    es: 'Notes: libreta por defecto para notas nuevas, recortes y emails',
    pt: 'Notes: caderno padrão para notas novas, recortes e emails',
  },
  items: [
    {
      product: 'notes',
      en: 'In Notes settings you can now pick a default notebook. New notes you make with no notebook open, pages you clip and notes you email to your Notes address go there, so they stop piling up unfiled. An email with @notebook in the subject still goes to that notebook. If you delete the default notebook, new notes go back to having no notebook.',
      es: 'En Ajustes de Notes ahora podés elegir una libreta por defecto. Las notas nuevas que creás sin una libreta abierta, las páginas que recortás y las notas que mandás por email a tu dirección de Notes van ahí, así no se juntan sin ordenar. Un email con @libreta en el asunto sigue yendo a esa libreta. Si borrás la libreta por defecto, las notas nuevas vuelven a quedar sin libreta.',
      pt: 'Nos Ajustes do Notes agora dá para escolher um caderno padrão. Notas novas criadas sem um caderno aberto, páginas recortadas e notas enviadas por email para o seu endereço do Notes vão para lá, e param de se acumular sem organização. Um email com @caderno no assunto continua indo para esse caderno. Se você excluir o caderno padrão, as notas novas voltam a ficar sem caderno.',
    },
  ],
} satisfies ChangelogEntry;
