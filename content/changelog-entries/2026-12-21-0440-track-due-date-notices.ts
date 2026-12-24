import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-0440-track-due-date-notices',
  date: '2026-12-21',
  title: {
    en: 'Track: a notice when an issue is due soon or overdue',
    es: 'Track: un aviso cuando un issue está por vencer o ya venció',
    pt: 'Track: um aviso quando um issue está para vencer ou já venceu',
  },
  items: [
    {
      product: 'track',
      en: 'As in Linear, whoever is assigned an open issue with a due date gets a notice in the Track Inbox the day before ("due tomorrow"), or on the day if the date was set late ("due today"), and another one the day after if it is still open ("past its due date"). The ones before the date go out from 8 in the morning in your time zone (Track settings, or Cal if Track has none). They land in Priority, follow your email preference and arrive as a Slack direct message if you turned reminders on. Changing the date brings new notices for the new date; issues that are done, cancelled, archived or in triage get none.',
      es: 'Como en Linear, quien tiene asignado un issue abierto con fecha de vencimiento recibe un aviso en el Inbox de Track el día anterior ("vence mañana"), o el mismo día si la fecha se puso tarde ("vence hoy"), y otro al día siguiente si sigue abierto ("ya venció"). Los de antes de la fecha salen desde las 8 de la mañana de tu zona horaria (la de los ajustes de Track, o la de Cal si Track no tiene). Llegan a Priority, siguen tu preferencia de email y van por mensaje directo de Slack si activaste los recordatorios. Si cambia la fecha, hay avisos nuevos para la nueva; los issues terminados, cancelados, archivados o en triage no reciben ninguno.',
      pt: 'Como no Linear, quem é responsável por um issue aberto com data de vencimento recebe um aviso na Inbox do Track no dia anterior ("vence amanhã"), ou no mesmo dia se a data foi definida tarde ("vence hoje"), e outro no dia seguinte se ainda estiver aberto ("já venceu"). Os de antes da data saem a partir das 8 da manhã do seu fuso horário (o das configurações do Track, ou o do Cal se o Track não tiver). Chegam em Priority, seguem sua preferência de email e vão por mensagem direta no Slack se você ativou os lembretes. Se a data muda, há avisos novos para a nova; issues concluídos, cancelados, arquivados ou em triagem não recebem nenhum.',
    },
  ],
} satisfies ChangelogEntry;
