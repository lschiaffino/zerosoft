import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-forms-empty-piping',
  date: '2026-12-12',
  title: {
    en: 'Forms: titles that quote an unanswered question no longer show a stray comma',
    es: 'Forms: los títulos que citan una pregunta sin responder ya no muestran una coma suelta',
    pt: 'Forms: títulos que citam uma pergunta sem resposta não mostram mais uma vírgula solta',
  },
  items: [
    {
      product: 'forms',
      en: 'When a title or ending quotes an answer that is still empty, like "How can we help, {{name}}?" in a one-page form, it now reads "How can we help?" instead of "How can we help, ?". Once the answer is filled in, the title shows it as before.',
      es: 'Cuando un título o un final cita una respuesta que todavía está vacía, como "¿En qué te ayudamos, {{name}}?" en un formulario de una sola página, ahora se lee "¿En qué te ayudamos?" en lugar de "¿En qué te ayudamos, ?". Cuando la respuesta se completa, el título la muestra como antes.',
      pt: 'Quando um título ou final cita uma resposta que ainda está vazia, como "Como podemos ajudar, {{name}}?" num formulário de uma página, agora aparece "Como podemos ajudar?" em vez de "Como podemos ajudar, ?". Quando a resposta é preenchida, o título a mostra como antes.',
    },
  ],
} satisfies ChangelogEntry;
