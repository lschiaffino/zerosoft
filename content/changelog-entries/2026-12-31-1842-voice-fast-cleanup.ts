import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1842-voice-fast-cleanup',
  date: '2026-12-31',
  title: {
    en: 'Voice: dictation cleanup waits less, and you choose how long',
    es: 'Voice: la limpieza del dictado espera menos, y vos elegís cuánto',
    pt: 'Voice: a limpeza do ditado espera menos, e você escolhe quanto',
  },
  items: [
    {
      product: 'voice',
      en: 'After transcribing, the AI cleanup could take longer than the transcription itself. Now it has a short time limit that grows with the length of the dictation (about 2 seconds for 100 words, 4 at most): if the AI does not answer in time, the rules cleanup is pasted. Short phrases skip the AI on the web too, as they already did in the desktop app. In Voice settings, Cleanup speed lets you pick Wait for the AI if you prefer the tidier result on long dictations.',
      es: 'Después de transcribir, la limpieza con IA podía tardar más que la transcripción. Ahora tiene un tope corto que crece con el largo del dictado (unos 2 segundos para 100 palabras, 4 como mucho): si la IA no contesta a tiempo, se pega la limpieza por reglas. Las frases cortas no pasan por la IA también en la web, como ya pasaba en la app de escritorio. En los ajustes de Voice, Velocidad de la limpieza te deja elegir Esperar a la IA si preferís el resultado más prolijo en dictados largos.',
      pt: 'Depois de transcrever, a limpeza com IA podia demorar mais que a transcrição. Agora ela tem um limite curto que cresce com o tamanho do ditado (uns 2 segundos para 100 palavras, 4 no máximo): se a IA não responder a tempo, cola a limpeza por regras. Frases curtas não passam pela IA também na web, como já acontecia no app de desktop. Nos ajustes do Voice, Velocidade da limpeza deixa você escolher Esperar a IA se preferir o resultado mais caprichado em ditados longos.',
    },
  ],
} satisfies ChangelogEntry;
