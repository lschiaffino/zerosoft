import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-0805-voice-dictation-bar-dialog',
  date: '2026-12-04',
  title: {
    en: 'Dictation: the microphone button no longer covers a dialog’s buttons on a phone-width screen',
    es: 'Dictado: el botón del micrófono ya no tapa los botones de un diálogo en una pantalla angosta',
    pt: 'Ditado: o botão do microfone não cobre mais os botões de um diálogo numa tela estreita',
  },
  items: [
    {
      product: 'voice',
      en: 'In a dialog on a narrow screen, the dictation button sat on the line between the last field and the row of buttons. It now stays clear of the dialog’s header and footer. When there is no free spot around the field, it stays hidden and the dictation shortcut still works.',
      es: 'En un diálogo en una pantalla angosta, el botón de dictar quedaba sobre la línea entre el último campo y la fila de botones. Ahora no toca la cabecera ni el pie del diálogo. Si no hay lugar libre alrededor del campo, no se muestra y el atajo de dictado sigue andando.',
      pt: 'Num diálogo numa tela estreita, o botão de ditar ficava sobre a linha entre o último campo e a fila de botões. Agora não toca o cabeçalho nem o rodapé do diálogo. Se não há espaço livre em volta do campo, ele não aparece e o atalho de ditado continua funcionando.',
    },
  ],
} satisfies ChangelogEntry;
