import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-0700-docs-paste-word-lists',
  date: '2026-12-27',
  title: {
    en: 'Docs: lists pasted from Word come in as bullets and numbers',
    es: 'Docs: las listas que pegás desde Word entran como viñetas y números',
    pt: 'Docs: listas coladas do Word entram como marcadores e números',
  },
  items: [
    {
      product: 'docs',
      en: 'Copying a bulleted or numbered list from Word for Windows or Mac and pasting it into a page left plain paragraphs that started with Office code such as "<![if !supportLists]>·". Each item now becomes a bulleted or numbered list item at the same level of nesting it had in Word, with its bold, italics and links. A numbered heading keeps its number.',
      es: 'Copiar una lista con viñetas o numerada desde Word para Windows o Mac y pegarla en una página dejaba párrafos sueltos que empezaban con código de Office, como "<![if !supportLists]>·". Ahora cada ítem entra como viñeta o número, con el mismo nivel de anidado que tenía en Word y con su negrita, cursiva y links. Un título numerado conserva su número.',
      pt: 'Copiar uma lista com marcadores ou numerada do Word para Windows ou Mac e colar em uma página deixava parágrafos soltos que começavam com código do Office, como "<![if !supportLists]>·". Agora cada item entra como marcador ou número, no mesmo nível de aninhamento que tinha no Word e com seu negrito, itálico e links. Um título numerado mantém o número.',
    },
  ],
} satisfies ChangelogEntry;
