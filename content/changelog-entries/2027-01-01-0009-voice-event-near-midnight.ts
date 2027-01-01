import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-0009-voice-event-near-midnight',
  date: '2027-01-01',
  title: {
    en: 'Voice: a meeting started just before midnight picks the event that begins after 00:00',
    es: 'Voice: una reunión que empieza justo antes de la medianoche toma el evento que arranca pasadas las 00:00',
    pt: 'Voice: uma reunião iniciada logo antes da meia-noite pega o evento que começa depois das 00:00',
  },
  items: [
    {
      product: 'voice',
      en: 'A new meeting takes the calendar event that is on now or starts in the next 10 minutes, with its title and attendees. In the last minutes of the day it only looked at today, so an event at 00:05 was left out. Now it also reaches the event about to start after midnight.',
      es: 'Una reunión nueva toma el evento del calendario que está pasando o empieza en los próximos 10 minutos, con su título y sus asistentes. En los últimos minutos del día solo miraba hoy, así que un evento a las 00:05 quedaba afuera. Ahora también alcanza al que está por empezar pasada la medianoche.',
      pt: 'Uma reunião nova pega o evento da agenda que está acontecendo ou começa nos próximos 10 minutos, com título e participantes. Nos últimos minutos do dia ela só olhava o dia de hoje, então um evento às 00:05 ficava de fora. Agora também alcança o que está para começar depois da meia-noite.',
    },
  ],
} satisfies ChangelogEntry;
