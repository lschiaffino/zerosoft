import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-1900-track-cycle-reschedule',
  date: '2026-12-21',
  title: {
    en: 'Track: upcoming cycles follow new cycle settings',
    es: 'Track: los cycles próximos siguen los ajustes nuevos',
    pt: 'Track: os cycles próximos seguem as configurações novas',
  },
  items: [
    {
      product: 'track',
      en: 'As in Linear, changing the length, cooldown or number of upcoming automatic cycles now reschedules the upcoming cycles right away. They keep their issues and links, the current cycle stays as it is, and if you lower the number of upcoming cycles only empty ones are removed. A cycle you renamed keeps its name.',
      es: 'Como en Linear, al cambiar la duración, el enfriamiento o cuántos cycles próximos tener, los cycles próximos se vuelven a fechar en el momento. Conservan sus issues y enlaces, el cycle en curso no cambia y, si bajás cuántos próximos tener, solo se borran los vacíos. Un cycle que renombraste conserva su nombre.',
      pt: 'Como no Linear, ao mudar a duração, a pausa ou quantos cycles próximos manter, os cycles próximos são reagendados na hora. Mantêm as issues e os links, o cycle em andamento não muda e, se você diminuir quantos próximos manter, só os vazios são apagados. Um cycle que você renomeou mantém o nome.',
    },
  ],
} satisfies ChangelogEntry;
