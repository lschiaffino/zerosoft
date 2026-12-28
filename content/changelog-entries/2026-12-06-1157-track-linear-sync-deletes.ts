import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-1157-track-linear-sync-deletes',
  date: '2026-12-06',
  title: {
    en: 'Track: the Linear sync copies deletions',
    es: 'Track: la sincronización con Linear copia los borrados',
    pt: 'Track: a sincronização com o Linear copia as exclusões',
  },
  items: [
    {
      product: 'track',
      en: 'An issue deleted in Track goes to the Linear trash, with its sub-issues, where it can still be restored. An issue moved to the Linear trash is deleted in Track. Comments deleted on one side are deleted on the other.',
      es: 'Un issue borrado en Track va a la papelera de Linear, con sus sub-issues, desde donde todavía se puede restaurar. Un issue que pasa a la papelera de Linear se borra en Track. Los comentarios borrados de un lado se borran del otro.',
      pt: 'Um issue excluído no Track vai para a lixeira do Linear, com os seus sub-issues, de onde ainda pode ser restaurado. Um issue que vai para a lixeira do Linear é excluído no Track. Comentários excluídos de um lado são excluídos do outro.',
    },
    {
      product: 'track',
      en: 'Archiving in Linear never deletes anything in Track: the sync reads the issue again and only deletes it if it is in the trash. Deletions made while the sync is paused go out when you resume, and you can turn deletions off in Track › Settings › Integrations › Linear.',
      es: 'Archivar en Linear nunca borra nada en Track: la sincronización vuelve a leer el issue y solo lo borra si está en la papelera. Lo que se borra con la sincronización en pausa sale al reanudar, y los borrados se pueden apagar en Track › Ajustes › Integraciones › Linear.',
      pt: 'Arquivar no Linear nunca exclui nada no Track: a sincronização lê o issue de novo e só o exclui se estiver na lixeira. O que é excluído com a sincronização em pausa sai ao retomar, e as exclusões podem ser desligadas em Track › Configurações › Integrações › Linear.',
    },
  ],
} satisfies ChangelogEntry;
