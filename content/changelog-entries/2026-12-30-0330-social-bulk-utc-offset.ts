import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-0330-social-bulk-utc-offset',
  date: '2026-12-30',
  title: {
    en: 'Social: bulk scheduling respects the time zone written in the CSV',
    es: 'Social: la programación masiva respeta la zona horaria que trae el CSV',
    pt: 'Social: o agendamento em massa respeita o fuso horário que vem no CSV',
  },
  items: [
    {
      product: 'social',
      en: 'When a date in the CSV ended in Z or an offset like -05:00, the time was read in the zone picked on screen and the post went out hours off. Now that time is used as written. Dates with milliseconds (2026-11-20T09:30:00.000Z) no longer show as invalid. Dates without a zone are still read in the zone you pick.',
      es: 'Cuando una fecha del CSV terminaba en Z o en una diferencia como -05:00, la hora se leía en la zona elegida en pantalla y la publicación salía horas antes o después. Ahora se usa la hora tal como viene. Las fechas con milisegundos (2026-11-20T09:30:00.000Z) ya no aparecen como inválidas. Las fechas sin zona se siguen leyendo en la zona que elegís.',
      pt: 'Quando uma data do CSV terminava em Z ou em uma diferença como -05:00, a hora era lida no fuso escolhido na tela e a publicação saía horas antes ou depois. Agora a hora é usada como está escrita. Datas com milissegundos (2026-11-20T09:30:00.000Z) não aparecem mais como inválidas. Datas sem fuso continuam sendo lidas no fuso que você escolhe.',
    },
  ],
} satisfies ChangelogEntry;
