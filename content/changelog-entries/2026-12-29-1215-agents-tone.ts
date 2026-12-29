import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-1215-agents-tone',
  date: '2026-12-29',
  title: {
    en: 'Agents: pick a tone of voice',
    es: 'Agents: elegí un tono de voz',
    pt: 'Agents: escolha um tom de voz',
  },
  items: [
    {
      product: 'agents',
      en: 'The Settings tab of an agent has a Tone of voice menu: professional, friendly or direct. The choice applies to every reply, in every channel, and is saved with the agent versions. If your instructions ask for something else, they win.',
      es: 'La pestaña Ajustes de un agente tiene un menú Tono de voz: profesional, cercano o directo. La elección vale para todas las respuestas, en todos los canales, y se guarda con las versiones del agente. Si tus instrucciones piden otra cosa, mandan ellas.',
      pt: 'A aba Ajustes de um agente tem um menu Tom de voz: profissional, próximo ou direto. A escolha vale para todas as respostas, em todos os canais, e é salva com as versões do agente. Se suas instruções pedirem outra coisa, elas mandam.',
    },
  ],
} satisfies ChangelogEntry;
