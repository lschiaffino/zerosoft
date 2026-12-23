import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-2310-crew-model-per-task',
  date: '2026-12-22',
  title: {
    en: 'Crew: pick the model for each task',
    es: 'Crew: elegí el modelo de cada tarea',
    pt: 'Crew: escolha o modelo de cada tarefa',
  },
  items: [
    {
      product: 'crew',
      en: 'The new task dialog now has a Model field. With Claude Code you pick Opus, Sonnet or Haiku; with Codex you pick how much it reasons (low, medium or high). Leave it empty and the agent uses its own default. The task page shows the model, and each follow-up can switch it from that round on: Haiku for a quick fix, Opus when the change is hard. Earlier rounds keep the model they ran with.',
      es: 'El diálogo de tarea nueva ahora tiene el campo Modelo. Con Claude Code elegís Opus, Sonnet o Haiku; con Codex, cuánto razona (bajo, medio o alto). Si lo dejás vacío, el agente usa el suyo. La tarea muestra el modelo y cada seguimiento lo puede cambiar desde esa ronda: Haiku para un arreglo rápido, Opus cuando el cambio es difícil. Las rondas anteriores guardan el modelo con el que corrieron.',
      pt: 'A janela de nova tarefa agora tem o campo Modelo. Com Claude Code você escolhe Opus, Sonnet ou Haiku; com Codex, quanto ele raciocina (baixo, médio ou alto). Se deixar vazio, o agente usa o padrão dele. A tarefa mostra o modelo e cada acompanhamento pode trocar a partir daquela rodada: Haiku para uma correção rápida, Opus quando a mudança é difícil. As rodadas anteriores guardam o modelo com que rodaram.',
    },
  ],
} satisfies ChangelogEntry;
