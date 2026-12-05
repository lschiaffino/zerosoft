import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-1401-lines-left-group-description-help',
  date: '2026-12-05',
  title: {
    en: 'Lines: a group the line left no longer says the description also changes in WhatsApp',
    es: 'Lines: un grupo del que la línea salió ya no dice que la descripción cambia también en WhatsApp',
    pt: 'Lines: um grupo de onde a linha saiu não diz mais que a descrição também muda no WhatsApp',
  },
  items: [
    {
      product: 'groups',
      en: 'On the page of a group the line already left, the description can no longer be edited, but the note "It also changes in WhatsApp" was still under it. That note is gone for those groups.',
      es: 'En la página de un grupo del que la línea ya salió, la descripción no se puede editar, pero debajo seguía la nota "Se cambia también en WhatsApp". En esos grupos la nota ya no aparece.',
      pt: 'Na página de um grupo de onde a linha já saiu, a descrição não pode ser editada, mas embaixo continuava a nota "Também muda no WhatsApp". Nesses grupos a nota não aparece mais.',
    },
  ],
} satisfies ChangelogEntry;
