import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-2222-track-pr-syntax',
  date: '2026-12-16',
  title: {
    en: 'Track: syntax highlighting in pull request reviews',
    es: 'Track: resaltado de sintaxis en la revisión de pull requests',
    pt: 'Track: destaque de sintaxe na revisão de pull requests',
  },
  items: [
    {
      product: 'track',
      en: 'The diff in a pull request review now colors keywords, strings, numbers and comments, in unified and split views. The language comes from the file extension: TypeScript, JavaScript, Python, Go, Rust, Ruby, shell, SQL, CSS, JSON, YAML and the C family (Java, Kotlin, Swift, C, C++, C#, PHP). A comment that spans several lines stays colored on each of them. Files in other languages show plain text as before. In split view, the line number columns are now narrow and the code gets the rest of the width.',
      es: 'El diff de la revisión de un pull request ahora colorea palabras clave, strings, números y comentarios, en la vista unificada y en la dividida. El lenguaje sale de la extensión del archivo: TypeScript, JavaScript, Python, Go, Rust, Ruby, shell, SQL, CSS, JSON, YAML y la familia de C (Java, Kotlin, Swift, C, C++, C#, PHP). Un comentario de varias líneas queda coloreado en cada una. Los archivos de otros lenguajes se ven en texto plano, como antes. En la vista dividida, las columnas de números de línea ahora son angostas y el código ocupa el resto del ancho.',
      pt: 'O diff da revisão de um pull request agora colore palavras-chave, strings, números e comentários, na visão unificada e na dividida. A linguagem vem da extensão do arquivo: TypeScript, JavaScript, Python, Go, Rust, Ruby, shell, SQL, CSS, JSON, YAML e a família do C (Java, Kotlin, Swift, C, C++, C#, PHP). Um comentário de várias linhas fica colorido em cada uma. Arquivos de outras linguagens aparecem em texto simples, como antes. Na visão dividida, as colunas de números de linha agora são estreitas e o código ocupa o resto da largura.',
    },
  ],
} satisfies ChangelogEntry;
