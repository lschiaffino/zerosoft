import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-2016-track-purge-audit',
  date: '2026-12-26',
  title: {
    en: 'Track: the audit log says when Recently deleted empties itself',
    es: 'Track: el audit log dice cuándo se vacía solo Borrados hace poco',
    pt: 'Track: o audit log diz quando Excluídos recentemente se esvazia sozinho',
  },
  items: [
    {
      product: 'track',
      en: 'When issues reach 30 days in Recently deleted and Track deletes them for good, the audit log gets one entry per team with how many issues went. You can filter by that action and it comes out in the CSV export. The entry of a private team is only shown to admins who are members of it.',
      es: 'Cuando los issues cumplen 30 días en Borrados hace poco y Track los borra del todo, el audit log suma una entrada por team con cuántos issues se fueron. Podés filtrar por esa acción y sale en el export CSV. La entrada de un team privado solo la ven los admins que son miembros.',
      pt: 'Quando os issues completam 30 dias em Excluídos recentemente e o Track os exclui de vez, o audit log ganha uma entrada por team com quantos issues foram embora. Dá para filtrar por essa ação e ela sai no export CSV. A entrada de um team privado só aparece para admins que são membros dele.',
    },
  ],
} satisfies ChangelogEntry;
