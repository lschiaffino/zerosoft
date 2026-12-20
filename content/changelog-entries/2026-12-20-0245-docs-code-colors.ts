import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-0245-docs-code-colors',
  date: '2026-12-20',
  title: {
    en: 'Docs: syntax colors in code blocks',
    es: 'Docs: colores de sintaxis en los bloques de código',
    pt: 'Docs: cores de sintaxe nos blocos de código',
  },
  items: [
    {
      product: 'docs',
      en: 'Code blocks now color keywords, strings, numbers and comments while you type, according to the language you pick in the block: JavaScript and TypeScript, Python, Go, Rust, Java, C and C++, C#, PHP, Ruby, Swift, Kotlin, SQL, Bash, JSON, YAML, HTML, CSS, Docker and diffs. Without a language, Docs guesses from the code; choose "Plain text" to leave a block without colors. Published pages and shared pages show the same colors, in light and dark mode.',
      es: 'Los bloques de código ahora colorean palabras clave, textos, números y comentarios mientras escribís, según el lenguaje que elijas en el bloque: JavaScript y TypeScript, Python, Go, Rust, Java, C y C++, C#, PHP, Ruby, Swift, Kotlin, SQL, Bash, JSON, YAML, HTML, CSS, Docker y diffs. Sin lenguaje, Docs lo deduce del código; elegí "Plain text" para dejar un bloque sin colores. Las páginas publicadas y las compartidas muestran los mismos colores, en modo claro y oscuro.',
      pt: 'Os blocos de código agora colorem palavras-chave, textos, números e comentários enquanto você digita, conforme a linguagem escolhida no bloco: JavaScript e TypeScript, Python, Go, Rust, Java, C e C++, C#, PHP, Ruby, Swift, Kotlin, SQL, Bash, JSON, YAML, HTML, CSS, Docker e diffs. Sem linguagem, o Docs deduz pelo código; escolha "Plain text" para deixar um bloco sem cores. As páginas publicadas e as compartilhadas mostram as mesmas cores, no modo claro e no escuro.',
    },
  ],
} satisfies ChangelogEntry;
