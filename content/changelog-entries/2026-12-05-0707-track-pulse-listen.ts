import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-0707-track-pulse-listen',
  date: '2026-12-05',
  title: {
    en: 'Track: listen to your updates',
    es: 'Track: escuchá tus updates',
    pt: 'Track: ouça seus updates',
  },
  items: [
    {
      product: 'track',
      en: 'Track › Updates has a Listen button that reads the loaded updates aloud, one by one: the project or initiative, its health, who wrote it and the text, without code blocks or links. The update being read is marked in the feed, and Stop or changing tabs ends it. It uses your browser voice, so the text stays on your device.',
      es: 'Track › Updates tiene un botón Escuchar que lee en voz alta los updates cargados, uno por uno: el proyecto o la iniciativa, su salud, quién lo escribió y el texto, sin bloques de código ni links. El update que se está leyendo queda marcado en el feed, y Detener o cambiar de pestaña lo corta. Usa la voz de tu navegador, así que el texto no sale de tu dispositivo.',
      pt: 'Track › Updates tem um botão Ouvir que lê em voz alta os updates carregados, um por um: o projeto ou a iniciativa, sua saúde, quem o escreveu e o texto, sem blocos de código nem links. O update que está sendo lido fica marcado no feed, e Parar ou trocar de aba encerra a leitura. Usa a voz do seu navegador, então o texto não sai do seu dispositivo.',
    },
  ],
} satisfies ChangelogEntry;
