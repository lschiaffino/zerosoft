import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-2340-track-search-typos',
  date: '2026-12-24',
  title: {
    en: 'Track: search forgives a typo',
    es: 'Track: la búsqueda perdona un error de tipeo',
    pt: 'Track: a busca perdoa um erro de digitação',
  },
  items: [
    {
      product: 'track',
      en: 'When nothing matches what you typed, Track › Search now shows the issues that match with one typo per word: a wrong letter, a missing one, an extra one or two swapped ("exportadro" finds "exportador"). It applies to words of 5 letters or more, and the page tells you the results are approximate. IDs, numbers and phrases in quotes are still matched as written, and the search box of a list keeps filtering exactly.',
      es: 'Cuando nada coincide con lo que escribiste, Track › Buscar ahora muestra los issues que coinciden con un error de tipeo por palabra: una letra cambiada, una que falta, una de más o dos al revés ("exportadro" encuentra "exportador"). Vale para palabras de 5 letras o más, y la página te avisa que los resultados son aproximados. Los IDs, los números y las frases entre comillas se siguen buscando tal cual, y la búsqueda de una lista sigue filtrando exacto.',
      pt: 'Quando nada corresponde ao que você digitou, Track › Buscar agora mostra os issues que correspondem com um erro de digitação por palavra: uma letra trocada, uma faltando, uma sobrando ou duas invertidas ("exportadro" encontra "exportador"). Vale para palavras de 5 letras ou mais, e a página avisa que os resultados são aproximados. IDs, números e frases entre aspas continuam sendo buscados como estão escritos, e a busca de uma lista continua filtrando de forma exata.',
    },
    {
      product: 'track',
      en: 'Text pasted with detached accents (as some Mac apps copy it) is now stored in the standard form, so searching without accents finds it. Titles, descriptions and comments saved before this change stay as they were.',
      es: 'El texto pegado con los acentos sueltos (como lo copian algunas apps de Mac) ahora se guarda en la forma estándar, así la búsqueda sin acentos lo encuentra. Los títulos, descripciones y comentarios guardados antes de este cambio quedan como estaban.',
      pt: 'O texto colado com acentos soltos (como alguns apps do Mac copiam) agora é guardado na forma padrão, assim a busca sem acentos o encontra. Os títulos, descrições e comentários salvos antes desta mudança ficam como estavam.',
    },
  ],
} satisfies ChangelogEntry;
