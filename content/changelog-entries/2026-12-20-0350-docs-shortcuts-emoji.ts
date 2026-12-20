import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-0350-docs-shortcuts-emoji',
  date: '2026-12-20',
  title: {
    en: 'Docs: turn a block into another with the keyboard, more formatting shortcuts, and emoji by name',
    es: 'Docs: convertir un bloque con el teclado, más atajos de formato y emojis por nombre',
    pt: 'Docs: converter um bloco pelo teclado, mais atalhos de formatação e emojis pelo nome',
  },
  items: [
    {
      product: 'docs',
      en: 'The shortcuts you know from Notion now work in Docs. Cmd+Option+a number (Ctrl+Shift+a number on Windows and Linux) turns the block you are in into text (0), a heading (1, 2, 3), a to-do (4), a bulleted list (5), a numbered list (6), a toggle (7) or code (8), and 9 creates a subpage; the "Turn into" menu shows each one. With text selected, Cmd+E makes inline code, Cmd+Shift+S strikes it through (Cmd+Shift+X also works, as in Google Docs) and Cmd+Shift+H highlights it; the same shortcut removes it. Type a colon and a name, like :fire or :rocket, to pick an emoji from a list, or close it with a second colon (:tada:) to write it directly; names work in English, Spanish and Portuguese.',
      es: 'Los atajos que conocés de Notion ahora andan en Docs. Cmd+Opción+un número (Ctrl+Shift+un número en Windows y Linux) convierte el bloque donde estás en texto (0), un título (1, 2, 3), un to-do (4), una lista con viñetas (5), una lista numerada (6), un toggle (7) o código (8), y el 9 crea una subpágina; el menú "Convertir en" muestra cada uno. Con texto seleccionado, Cmd+E lo deja como código en línea, Cmd+Shift+S lo tacha (también Cmd+Shift+X, como en Google Docs) y Cmd+Shift+H lo resalta; el mismo atajo lo saca. Escribí dos puntos y un nombre, como :fuego o :cohete, para elegir un emoji de una lista, o cerralo con otros dos puntos (:tada:) para escribirlo directo; los nombres andan en español, inglés y portugués.',
      pt: 'Os atalhos que você conhece do Notion agora funcionam no Docs. Cmd+Option+um número (Ctrl+Shift+um número no Windows e no Linux) converte o bloco em que você está em texto (0), um título (1, 2, 3), um to-do (4), uma lista com marcadores (5), uma lista numerada (6), um toggle (7) ou código (8), e o 9 cria uma subpágina; o menu "Converter em" mostra cada um. Com texto selecionado, Cmd+E deixa como código em linha, Cmd+Shift+S risca (Cmd+Shift+X também, como no Google Docs) e Cmd+Shift+H destaca; o mesmo atalho remove. Digite dois pontos e um nome, como :fogo ou :foguete, para escolher um emoji em uma lista, ou feche com outros dois pontos (:tada:) para escrever direto; os nomes funcionam em português, espanhol e inglês.',
    },
  ],
} satisfies ChangelogEntry;
