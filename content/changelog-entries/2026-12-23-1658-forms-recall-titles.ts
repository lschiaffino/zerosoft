import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-1658-forms-recall-titles',
  date: '2026-12-23',
  title: {
    en: 'Forms: results no longer show {{name}} in question titles',
    es: 'Forms: los resultados ya no muestran {{name}} en los títulos de las preguntas',
    pt: 'Forms: os resultados não mostram mais {{name}} nos títulos das perguntas',
  },
  items: [
    {
      product: 'forms',
      en: 'A question that quotes an earlier answer reads "How can we help, …?" in the responses table, the summary, the drop-off chart and the CSV header. A single response, its CSV row and the notification email fill it in with that person\'s answer.',
      es: 'Una pregunta que cita una respuesta anterior se lee "How can we help, …?" en la tabla de respuestas, el resumen, el gráfico de abandono y el encabezado del CSV. Una respuesta sola, su fila del CSV y el email de aviso la completan con lo que contestó esa persona.',
      pt: 'Uma pergunta que cita uma resposta anterior aparece como "How can we help, …?" na tabela de respostas, no resumo, no gráfico de abandono e no cabeçalho do CSV. Uma resposta sozinha, sua linha do CSV e o e-mail de aviso a completam com o que essa pessoa respondeu.',
    },
  ],
} satisfies ChangelogEntry;
