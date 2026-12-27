import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-1215-people-data-check',
  date: '2026-12-26',
  title: {
    en: 'People: a data check in Reports shows which profiles have gaps',
    es: 'People: un control de datos en Reportes muestra qué fichas están incompletas',
    pt: 'People: uma verificação de dados em Relatórios mostra quais perfis estão incompletos',
  },
  items: [
    {
      product: 'people',
      en: 'Reports now lists active profiles with no manager, department, location, job title, start date, work email or time zone, with a count for each and links to the first profiles. If only one person has no manager, they are treated as the head of the org chart and not flagged. Only HR sees it.',
      es: 'Reportes ahora lista las fichas activas sin manager, área, ubicación, puesto, fecha de ingreso, email laboral o zona horaria, con la cantidad de cada una y links a las primeras fichas. Si una sola persona no tiene manager, se la toma como la cabeza del organigrama y no se marca. Solo lo ve HR.',
      pt: 'Relatórios agora lista os perfis ativos sem gestor, área, localização, cargo, data de admissão, email de trabalho ou fuso horário, com a contagem de cada um e links para os primeiros perfis. Se só uma pessoa não tem gestor, ela é tratada como a cabeça do organograma e não é marcada. Só o RH vê.',
    },
  ],
} satisfies ChangelogEntry;
