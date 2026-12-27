import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1405-people-birthday-share',
  date: '2026-12-25',
  title: {
    en: 'People: hide your own birthday',
    es: 'People: ocultá tu cumpleaños',
    pt: 'People: oculte seu aniversário',
  },
  items: [
    {
      product: 'people',
      en: 'Each person decides whether to share their birthday with the team, like in BambooHR. Turn off "Share my birthday with the team" on your profile and your birthday leaves the Coming up panel and your profile for coworkers. HR still sees your date of birth, with a note that you do not share it.',
      es: 'Cada persona decide si comparte su cumpleaños con el equipo, como en BambooHR. Apagá "Compartir mi cumpleaños con el equipo" en tu ficha y tu cumpleaños sale del panel Lo que viene y de tu ficha para el resto. HR sigue viendo tu fecha de nacimiento, con un aviso de que no la compartís.',
      pt: 'Cada pessoa decide se compartilha o aniversário com a equipe, como no BambooHR. Desligue "Compartilhar meu aniversário com a equipe" no seu perfil e seu aniversário sai do painel Em breve e do seu perfil para os outros. O RH continua vendo sua data de nascimento, com um aviso de que você não a compartilha.',
    },
  ],
} satisfies ChangelogEntry;
