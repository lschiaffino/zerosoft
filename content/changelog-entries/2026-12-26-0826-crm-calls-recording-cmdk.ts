import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0826-crm-calls-recording-cmdk',
  date: '2026-12-26',
  title: {
    en: 'CRM: listen to call recordings from the Calls list',
    es: 'CRM: escuchar la grabación de una llamada desde la lista de Llamadas',
    pt: 'CRM: ouvir a gravação de uma chamada pela lista de Chamadas',
  },
  items: [
    {
      product: 'crm',
      en: 'In CRM › Calls, a call made from the browser with a recording has a play button next to its title. The player opens under the row and Esc closes it.',
      es: 'En CRM › Llamadas, una llamada hecha desde el navegador con grabación tiene un botón para escucharla junto al título. El reproductor se abre debajo de la fila y Esc lo cierra.',
      pt: 'Em CRM › Chamadas, uma chamada feita pelo navegador com gravação tem um botão para ouvi-la ao lado do título. O player abre embaixo da linha e Esc o fecha.',
    },
    {
      product: 'crm',
      en: 'Cmd+K finds calls by title, contact, company or deal, in any channel, and opens the call in the Calls list with its recording ready.',
      es: 'Cmd+K encuentra llamadas por título, contacto, empresa o deal, de cualquier canal, y abre la llamada en la lista de Llamadas con la grabación lista.',
      pt: 'O Cmd+K encontra chamadas pelo título, contato, empresa ou negócio, de qualquer canal, e abre a chamada na lista de Chamadas com a gravação pronta.',
    },
  ],
} satisfies ChangelogEntry;
