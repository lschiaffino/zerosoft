import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1412-pulse-nested-cohorts',
  date: '2026-12-31',
  title: {
    en: 'Pulse: build a cohort from other cohorts',
    es: 'Pulse: armá una cohorte con otras cohortes',
    pt: 'Pulse: monte uma coorte com outras coortes',
  },
  items: [
    {
      product: 'pulse',
      en: 'A cohort rule group can now ask for people who are in, or not in, other cohorts of the project, dynamic or static. For example, "Signed up this month" and not in "Paying customers". Each group takes up to 5 cohorts. Pulse does not let a cohort include itself through another one, and a cohort that was deleted is marked in the editor.',
      es: 'Un grupo de reglas de una cohorte ahora puede pedir gente que esté, o que no esté, en otras cohortes del proyecto, dinámicas o estáticas. Por ejemplo, "Se registró este mes" y no está en "Clientes que pagan". Cada grupo acepta hasta 5 cohortes. Pulse no deja que una cohorte se incluya a sí misma a través de otra, y una cohorte borrada se marca en el editor.',
      pt: 'Um grupo de regras de uma coorte agora pode pedir pessoas que estão, ou que não estão, em outras coortes do projeto, dinâmicas ou estáticas. Por exemplo, "Cadastrou neste mês" e não está em "Clientes pagantes". Cada grupo aceita até 5 coortes. O Pulse não deixa uma coorte incluir a si mesma por meio de outra, e uma coorte excluída aparece marcada no editor.',
    },
  ],
} satisfies ChangelogEntry;
