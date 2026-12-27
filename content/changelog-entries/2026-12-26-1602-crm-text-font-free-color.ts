import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-crm-text-font-free-color',
  date: '2026-12-26',
  title: {
    en: 'CRM: any text color and a font in emails and notes',
    es: 'CRM: cualquier color de texto y tipografía en emails y notas',
    pt: 'CRM: qualquer cor de texto e fonte em emails e notas',
  },
  items: [
    {
      product: 'crm',
      en: 'The text color menu of the formatting bar now takes any color: pick it or type its code (for example #1a73e8) and press Apply. The six quick colors are still there.',
      es: 'El menú de color de texto de la barra de formato ahora acepta cualquier color: elegilo o escribí su código (por ejemplo #1a73e8) y tocá Aplicar. Los seis colores rápidos siguen ahí.',
      pt: 'O menu de cor do texto da barra de formatação agora aceita qualquer cor: escolha ou digite o código (por exemplo #1a73e8) e toque em Aplicar. As seis cores rápidas continuam lá.',
    },
    {
      product: 'crm',
      en: 'A new Font button changes the font of the selected text: Arial, Georgia, Times New Roman, Courier New, Verdana or Trebuchet MS. It works in emails, the signature, templates and notes, and the email goes out with that font.',
      es: 'Un botón nuevo, Tipografía, cambia la letra del texto que elegiste: Arial, Georgia, Times New Roman, Courier New, Verdana o Trebuchet MS. Anda en emails, la firma, plantillas y notas, y el email sale con esa letra.',
      pt: 'Um novo botão, Fonte, muda a letra do texto selecionado: Arial, Georgia, Times New Roman, Courier New, Verdana ou Trebuchet MS. Funciona em emails, na assinatura, em modelos e notas, e o email sai com essa fonte.',
    },
  ],
} satisfies ChangelogEntry;
