import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-forms-char-counter',
  date: '2026-12-12',
  title: {
    en: 'Forms: a character counter on text questions with a maximum',
    es: 'Forms: contador de caracteres en las preguntas de texto con máximo',
    pt: 'Forms: contador de caracteres nas perguntas de texto com máximo',
  },
  items: [
    {
      product: 'forms',
      en: 'When a short or long text question has a maximum length, the field shows how many characters you typed out of the limit. In the last 10 characters (or the last 10% on long limits) the count turns bold and screen readers announce how many are left.',
      es: 'Cuando una pregunta de texto corto o largo tiene un largo máximo, el campo muestra cuántos caracteres escribiste sobre el tope. En los últimos 10 caracteres (o el último 10% en topes largos) el número se marca en negrita y los lectores de pantalla anuncian cuántos quedan.',
      pt: 'Quando uma pergunta de texto curto ou longo tem um tamanho máximo, o campo mostra quantos caracteres você digitou do limite. Nos últimos 10 caracteres (ou nos últimos 10% em limites longos) o número fica em negrito e os leitores de tela anunciam quantos restam.',
    },
  ],
} satisfies ChangelogEntry;
