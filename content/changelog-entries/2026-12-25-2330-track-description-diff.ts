import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-2330-track-description-diff',
  date: '2026-12-25',
  title: {
    en: 'Track: description history shows what changed',
    es: 'Track: el historial de la descripción muestra qué cambió',
    pt: 'Track: o histórico da descrição mostra o que mudou',
  },
  items: [
    {
      product: 'track',
      en: 'In "Description history…", the version you pick is now compared with the current description: text that is gone appears struck through and text added later appears underlined. Turn off "Show changes" to read the version as it was.',
      es: 'En "Historial de la descripción…", la versión que elegís ahora se compara con la descripción actual: el texto que ya no está aparece tachado y el que se agregó después, subrayado. Apagá "Mostrar cambios" para leer la versión tal como era.',
      pt: 'Em "Histórico da descrição…", a versão que você escolhe agora é comparada com a descrição atual: o texto que saiu aparece riscado e o que entrou depois, sublinhado. Desligue "Mostrar mudanças" para ler a versão como ela era.',
    },
  ],
} satisfies ChangelogEntry;
