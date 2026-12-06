import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-1230-track-offline-full-copy',
  date: '2026-12-06',
  title: {
    en: 'Track: save all of Track on your device',
    es: 'Track: guardá todo Track en tu dispositivo',
    pt: 'Track: salve todo o Track no seu dispositivo',
  },
  items: [
    {
      product: 'track',
      en: 'Settings › Offline › All of Track saves every team, project and issue you can see, so Track opens without a connection even for issues you never opened. Open issues go first, and how many fit depends on How much to store.',
      es: 'Ajustes › Sin conexión › Todo Track guarda todos los teams, proyectos e issues que ves, así Track abre sin conexión incluso con issues que nunca abriste. Primero van los issues abiertos, y cuántos entran depende de Cuánto guardar.',
      pt: 'Configurações › Sem conexão › Todo o Track salva todos os times, projetos e issues que você vê, assim o Track abre sem conexão mesmo com issues que você nunca abriu. Os issues abertos vêm primeiro, e quantos cabem depende de Quanto guardar.',
    },
    {
      product: 'track',
      en: 'Turn on Keep it up to date and Track saves everything again when you open it with a connection, at most every 12 hours.',
      es: 'Con Mantenerlo al día prendido, Track vuelve a guardar todo cuando lo abrís con conexión, como mucho cada 12 horas.',
      pt: 'Com Manter atualizado ligado, o Track salva tudo de novo quando você o abre com conexão, no máximo a cada 12 horas.',
    },
  ],
} satisfies ChangelogEntry;
