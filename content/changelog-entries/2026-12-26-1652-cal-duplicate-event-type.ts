import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-1652-cal-duplicate-event-type',
  date: '2026-12-26',
  title: {
    en: 'Cal: duplicate an event type',
    es: 'Cal: duplicar un tipo de evento',
    pt: 'Cal: duplicar um tipo de evento',
  },
  items: [
    {
      product: 'cal',
      en: 'Each event type has a Duplicate button in the list and in the editor. The copy keeps the duration, questions, locations, limits, price, hours, hosts and workflow steps, gets a URL ending in -copy and opens in the editor so you can rename it. Use it to make the 15, 30 and 60 minute versions of the same meeting. Workflow steps are copied only when an admin duplicates.',
      es: 'Cada tipo de evento tiene un botón Duplicar en la lista y en el editor. La copia mantiene la duración, las preguntas, las ubicaciones, los límites, el precio, el horario, los anfitriones y los pasos de workflow, recibe una URL terminada en -copy y se abre en el editor para cambiarle el nombre. Sirve para armar las versiones de 15, 30 y 60 minutos de la misma reunión. Los pasos de workflow se copian solo si duplica un admin.',
      pt: 'Cada tipo de evento tem um botão Duplicar na lista e no editor. A cópia mantém a duração, as perguntas, os locais, os limites, o preço, o horário, os anfitriões e as etapas de workflow, recebe uma URL terminada em -copy e abre no editor para você mudar o nome. Serve para montar as versões de 15, 30 e 60 minutos da mesma reunião. As etapas de workflow são copiadas só quando um admin duplica.',
    },
  ],
} satisfies ChangelogEntry;
