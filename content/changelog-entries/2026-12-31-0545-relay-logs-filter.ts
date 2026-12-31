import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-0545-relay-logs-filter',
  date: '2026-12-31',
  title: {
    en: 'Relay: the message log keeps the filter you picked last',
    es: 'Relay: el registro de mensajes respeta el último filtro que elegiste',
    pt: 'Relay: o registro de mensagens respeita o último filtro que você escolheu',
  },
  items: [
    {
      product: 'relay',
      en: 'In the message log, switching quickly between Sent and Received, or between numbers, could leave the list of the previous filter on screen if its answer arrived late. Now the list always matches the filter that is selected.',
      es: 'En el registro de mensajes, si pasabas rápido de Enviados a Recibidos, o de un número a otro, podía quedar en pantalla la lista del filtro anterior cuando su respuesta llegaba tarde. Ahora la lista siempre es la del filtro elegido.',
      pt: 'No registro de mensagens, se você passava rápido de Enviadas para Recebidas, ou de um número para outro, a lista do filtro anterior podia ficar na tela quando a resposta dele chegava atrasada. Agora a lista é sempre a do filtro escolhido.',
    },
  ],
} satisfies ChangelogEntry;
