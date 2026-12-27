import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-0910-track-initiative-update-reminders',
  date: '2026-12-22',
  title: {
    en: 'Track: update reminders on initiatives',
    es: 'Track: recordatorios de update en las iniciativas',
    pt: 'Track: lembretes de update nas iniciativas',
  },
  items: [
    {
      product: 'track',
      en: 'Initiatives remind their owner to post an update, as in Linear. In the initiative properties, pick Weekly, Every 2 weeks or Off under Update reminders, and the day. The owner gets a notice in the Inbox at 9:00 in their time zone while the initiative is active, unless someone already posted an update in that period. New initiatives start weekly on Friday; the ones you already had stay off until you turn it on.',
      es: 'Las iniciativas le recuerdan a su responsable que publique un update, como en Linear. En las propiedades de la iniciativa elegí Semanal, Cada 2 semanas o Apagado en Recordatorio de update, y el día. El responsable recibe un aviso en el Inbox a las 9:00 de su zona horaria mientras la iniciativa está activa, salvo que alguien ya haya publicado un update en ese período. Las nuevas arrancan semanales los viernes; las que ya tenías quedan apagadas hasta que lo prendas.',
      pt: 'As iniciativas lembram o responsável de publicar um update, como no Linear. Nas propriedades da iniciativa escolha Semanal, A cada 2 semanas ou Desligado em Lembrete de update, e o dia. O responsável recebe um aviso no Inbox às 9:00 do seu fuso enquanto a iniciativa está ativa, a menos que alguém já tenha publicado um update nesse período. As novas começam semanais às sextas; as que você já tinha ficam desligadas até você ativar.',
    },
  ],
} satisfies ChangelogEntry;
