import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1330-track-cmdk-exact-title',
  date: '2026-12-27',
  title: {
    en: 'Track: ⌘K shows the issue whose title you typed first',
    es: 'Track: ⌘K muestra primero el issue cuyo título escribiste',
    pt: 'Track: o ⌘K mostra primeiro o issue cujo título você digitou',
  },
  items: [
    {
      product: 'track',
      en: 'Typing the full title of an issue in ⌘K listed the issues with those words by last update, so with more than five of them the one you were looking for could be left out. Now an issue whose title is exactly what you typed comes first (capitals do not matter), right after an exact ID, as in Linear.',
      es: 'Escribir el título completo de un issue en ⌘K listaba los issues con esas palabras por última actualización, así que con más de cinco el que buscabas podía quedar afuera. Ahora el issue cuyo título es exactamente lo que escribiste sale primero (sin importar mayúsculas), justo después de un ID exacto, como en Linear.',
      pt: 'Digitar o título completo de um issue no ⌘K listava os issues com essas palavras pela última atualização, então com mais de cinco o que você procurava podia ficar de fora. Agora o issue cujo título é exatamente o que você digitou aparece primeiro (sem importar maiúsculas), logo depois de um ID exato, como no Linear.',
    },
  ],
} satisfies ChangelogEntry;
