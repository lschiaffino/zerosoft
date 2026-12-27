import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-0415-lines-mask-keeps-dates',
  date: '2026-12-27',
  title: {
    en: 'Lines: hidden phone numbers no longer hide dates',
    es: 'Lines: ocultar los teléfonos ya no oculta las fechas',
    pt: 'Lines: ocultar os telefones não oculta mais as datas',
  },
  items: [
    {
      product: 'groups',
      en: 'For people who see phone numbers hidden, a date like 2026-12-27 or 27-12-2026 in a note, a task, an export or the activity log was hidden as if it were a number. Now dates stay readable and phone numbers are still hidden. Editing that text keeps both as they were.',
      es: 'A quien ve los teléfonos ocultos, una fecha como 2026-12-27 o 27-12-2026 en una nota, una tarea, una exportación o el registro de actividad se le ocultaba como si fuera un número. Ahora las fechas se leen y los teléfonos siguen ocultos. Al editar ese texto, las dos cosas quedan como estaban.',
      pt: 'Para quem vê os telefones ocultos, uma data como 2026-12-27 ou 27-12-2026 numa nota, numa tarefa, numa exportação ou no registro de atividade ficava oculta como se fosse um número. Agora as datas aparecem e os telefones continuam ocultos. Ao editar esse texto, os dois ficam como estavam.',
    },
  ],
} satisfies ChangelogEntry;
