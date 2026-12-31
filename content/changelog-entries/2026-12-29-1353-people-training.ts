import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-1353-people-training',
  date: '2026-12-29',
  title: {
    en: 'People: track training and who is overdue',
    es: 'People: capacitaciones y quién está vencido',
    pt: 'People: treinamentos e quem está vencido',
  },
  items: [
    {
      product: 'people',
      en: 'HR adds courses in Settings, Training: a category, a link, whether everyone has to take it within a number of days of their start date, and how often it renews. Each profile has a Training tab with every course marked up to date, due or overdue, and the history of completions with date, hours, instructor and notes. A course can let people record it themselves. Reports lists what is overdue or due within 30 days, with a link to each profile.',
      es: 'HR suma cursos en Ajustes, Capacitaciones: categoría, link, si es obligatorio para todos en una cantidad de días desde el ingreso y cada cuánto se renueva. Cada ficha tiene una pestaña Capacitaciones con cada curso al día, pendiente o vencido, y el historial con fecha, horas, instructor y notas. Un curso puede dejar que cada persona lo registre. Reportes lista lo vencido o por vencer en 30 días, con link a cada ficha.',
      pt: 'O RH adiciona cursos em Configurações, Treinamentos: categoria, link, se é obrigatório para todos em um número de dias após o início e a cada quanto tempo se renova. Cada perfil tem uma aba Treinamentos com cada curso em dia, pendente ou vencido, e o histórico com data, horas, instrutor e notas. Um curso pode deixar cada pessoa registrá-lo. Relatórios lista o que está vencido ou vence em 30 dias, com link para cada perfil.',
    },
  ],
} satisfies ChangelogEntry;
