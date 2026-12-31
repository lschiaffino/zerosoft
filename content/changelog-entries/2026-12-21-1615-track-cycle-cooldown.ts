import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-1615-track-cycle-cooldown',
  date: '2026-12-21',
  title: {
    en: 'Track: cooldown between automatic cycles and more upcoming cycles',
    es: 'Track: enfriamiento entre cycles automáticos y más cycles próximos',
    pt: 'Track: pausa entre cycles automáticos e mais cycles próximos',
  },
  items: [
    {
      product: 'track',
      en: 'As in Linear, automatic cycles in team settings › Cycles now have a cooldown (none to 4 weeks) and a number of upcoming cycles to keep created (1 to 8). During a cooldown there is no current cycle, and unfinished work from the cycle that ended moves to the next one. Saving creates the missing cycles right away.',
      es: 'Como en Linear, los cycles automáticos en los ajustes del team › Cycles ahora tienen enfriamiento (ninguno a 4 semanas) y cuántos cycles próximos tener creados (1 a 8). Durante el enfriamiento no hay cycle en curso, y lo sin terminar del cycle que cerró pasa al siguiente. Al guardar se crean ya los cycles que faltan.',
      pt: 'Como no Linear, os cycles automáticos nas configurações do time › Cycles agora têm pausa (nenhuma a 4 semanas) e quantos cycles próximos manter criados (1 a 8). Durante a pausa não há cycle em andamento, e o que não terminou do cycle que fechou passa para o próximo. Ao salvar, os cycles que faltam são criados na hora.',
    },
  ],
} satisfies ChangelogEntry;
