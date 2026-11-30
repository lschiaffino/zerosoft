import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-0400-lines-older-files',
  date: '2026-11-30',
  title: {
    en: 'Lines: some files from older versions no longer open',
    es: 'Lines: algunos archivos de versiones anteriores ya no se abren',
    pt: 'Lines: alguns arquivos de versões anteriores não abrem mais',
  },
  items: [
    {
      product: 'groups',
      en: 'A file stored by an older version of Lines that zerosoft cannot match to your workspace shows as no longer available instead of opening. This also applies when using it as a sticker or transcribing it. Ask for it again in the chat if you need it.',
      es: 'Un archivo guardado por una versión anterior de Lines que zerosoft no puede asociar a tu workspace aparece como no disponible, en vez de abrirse. Lo mismo al usarlo como sticker o transcribirlo. Si lo necesitás, pedilo de nuevo en el chat.',
      pt: 'Um arquivo guardado por uma versão anterior do Lines que o zerosoft não consegue associar ao seu workspace aparece como indisponível, em vez de abrir. O mesmo vale ao usá-lo como figurinha ou transcrevê-lo. Se precisar, peça de novo na conversa.',
    },
  ],
} satisfies ChangelogEntry;
