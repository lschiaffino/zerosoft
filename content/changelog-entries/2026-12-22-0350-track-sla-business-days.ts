import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-0350-track-sla-business-days',
  date: '2026-12-22',
  title: {
    en: 'Track: SLAs in business days',
    es: 'Track: SLAs en días hábiles',
    pt: 'Track: SLAs em dias úteis',
  },
  items: [
    {
      product: 'track',
      en: 'Team SLAs can count business days only, as in Linear. Turn on Count business days only in the team settings, Triage, under SLAs: Saturdays and Sundays in your time zone stop counting toward the deadline, and a one-week SLA becomes 5 business days. An issue that arrives on a weekend starts its clock on Monday. Turning it on or off recalculates the deadlines of open issues, and the at risk and breached notices follow the new dates.',
      es: 'Los SLAs de un equipo pueden contar solo días hábiles, como en Linear. Prendé Contar solo días hábiles en los ajustes del equipo, Triage, en SLAs: los sábados y domingos de tu zona horaria dejan de contar para el plazo, y un SLA de una semana pasa a ser de 5 días hábiles. Un issue que llega el fin de semana empieza a correr el lunes. Prenderlo o apagarlo recalcula los plazos de los issues abiertos, y los avisos de en riesgo y vencido siguen las fechas nuevas.',
      pt: 'Os SLAs de uma equipe podem contar só dias úteis, como no Linear. Ative Contar só dias úteis nas configurações da equipe, Triagem, em SLAs: os sábados e domingos do seu fuso horário deixam de contar para o prazo, e um SLA de uma semana passa a ser de 5 dias úteis. Um issue que chega no fim de semana começa a contar na segunda. Ativar ou desativar recalcula os prazos dos issues abertos, e os avisos de em risco e vencido seguem as datas novas.',
    },
  ],
} satisfies ChangelogEntry;
