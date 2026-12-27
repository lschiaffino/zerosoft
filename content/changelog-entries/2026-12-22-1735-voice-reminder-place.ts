import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-1735-voice-reminder-place',
  date: '2026-12-22',
  title: {
    en: 'Voice: the meeting reminder no longer covers the Send button',
    es: 'Voice: el aviso de reunión ya no tapa el botón Enviar',
    pt: 'Voice: o aviso de reunião não cobre mais o botão Enviar',
  },
  items: [
    {
      product: 'voice',
      en: 'The notice before a meeting sat in the bottom right corner, on top of the Send button in Inbox, Chat, Lines and Talk, and above open dialogs. It now shows in the top right corner under the top bar, below menus and dialogs. Esc closes it, and it closes by itself 5 minutes after the meeting starts.',
      es: 'El aviso antes de una reunión aparecía abajo a la derecha, encima del botón Enviar de Inbox, Chat, Lines y Talk, y por encima de los diálogos abiertos. Ahora aparece arriba a la derecha, bajo la barra superior, por debajo de menús y diálogos. Esc lo cierra, y se cierra solo 5 minutos después de que empieza la reunión.',
      pt: 'O aviso antes de uma reunião aparecia no canto inferior direito, em cima do botão Enviar do Inbox, Chat, Lines e Talk, e acima dos diálogos abertos. Agora aparece no canto superior direito, sob a barra superior, abaixo de menus e diálogos. Esc fecha o aviso, e ele fecha sozinho 5 minutos depois que a reunião começa.',
    },
  ],
} satisfies ChangelogEntry;
