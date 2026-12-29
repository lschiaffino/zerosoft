import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-0510-pulse-survey-dates-zone',
  date: '2026-12-29',
  title: {
    en: 'Pulse: survey start and end dates follow the project time zone',
    es: 'Pulse: las fechas de inicio y fin de una encuesta siguen la zona del proyecto',
    pt: 'Pulse: as datas de início e fim de uma pesquisa seguem o fuso do projeto',
  },
  items: [
    {
      product: 'pulse',
      en: 'When a project used a named time zone (like America/New_York) from Settings, a survey’s start and end dates were cut at midnight UTC instead of local midnight, so a survey could stop hours before its last day was over or start hours early. They now begin and end at midnight in the project’s zone, daylight saving included. Surveys you already saved keep their times until you save them again.',
      es: 'Si un proyecto usaba una zona con nombre (como America/Argentina/Buenos_Aires) en Ajustes, las fechas de inicio y fin de una encuesta se cortaban a la medianoche UTC y no a la medianoche local: una encuesta podía terminar horas antes de que acabara su último día o arrancar horas antes. Ahora empiezan y terminan a la medianoche de la zona del proyecto, con horario de verano incluido. Las encuestas que ya guardaste mantienen sus horas hasta que las vuelvas a guardar.',
      pt: 'Quando um projeto usava um fuso com nome (como America/Sao_Paulo) em Configurações, as datas de início e fim de uma pesquisa eram cortadas à meia-noite UTC e não à meia-noite local: uma pesquisa podia terminar horas antes do fim do último dia ou começar horas antes. Agora começam e terminam à meia-noite no fuso do projeto, com horário de verão incluído. As pesquisas que você já salvou mantêm seus horários até serem salvas de novo.',
    },
  ],
} satisfies ChangelogEntry;
