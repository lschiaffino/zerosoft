import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-crm-text-color-size',
  date: '2026-12-26',
  title: {
    en: 'CRM: text color and size in emails, the signature and notes',
    es: 'CRM: color y tamaño de texto en emails, la firma y las notas',
    pt: 'CRM: cor e tamanho do texto em emails, na assinatura e nas notas',
  },
  items: [
    {
      product: 'crm',
      en: 'The formatting bar in the CRM has two new buttons: text color (red, orange, green, blue, purple or gray) and text size (small, normal or large). Select the text and pick one. It works in the email composer, your signature, templates, snippets, notes and comments, and the email goes out with that color and size.',
      es: 'La barra de formato del CRM tiene dos botones nuevos: color del texto (rojo, naranja, verde, azul, violeta o gris) y tamaño del texto (chico, normal o grande). Seleccioná el texto y elegí uno. Funciona en el composer de email, tu firma, las plantillas, los snippets, las notas y los comentarios, y el email sale con ese color y ese tamaño.',
      pt: 'A barra de formatação do CRM tem dois botões novos: cor do texto (vermelho, laranja, verde, azul, roxo ou cinza) e tamanho do texto (pequeno, normal ou grande). Selecione o texto e escolha um. Funciona no editor de email, na sua assinatura, nos modelos, nos snippets, nas notas e nos comentários, e o email sai com essa cor e esse tamanho.',
    },
  ],
} satisfies ChangelogEntry;
