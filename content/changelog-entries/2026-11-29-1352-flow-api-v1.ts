import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1352-flow-api-v1',
  date: '2026-11-29',
  title: {
    en: 'Flow: run flows from the API',
    es: 'Flow: corré flows desde la API',
    pt: 'Flow: execute flows pela API',
  },
  items: [
    {
      product: 'flow',
      en: 'The API v1 now covers Flow. With a key that has the new flows:run scope you can list your flows, run one that is on with your own data as the trigger, and read each run with its steps. A run waits in the queue by default; send "wait": true to get the result in the same response. The run URL is in each flow\'s settings, next to a link to the API reference. Running needs a key created by a workspace admin.',
      es: 'La API v1 ahora incluye Flow. Con una clave con el nuevo scope flows:run podés listar tus flows, correr uno prendido con tus propios datos como trigger y leer cada corrida con sus pasos. Una corrida queda en cola por defecto; mandá "wait": true para recibir el resultado en la misma respuesta. La URL para correrlo está en la configuración de cada flow, junto a un link a la referencia de la API. Correr pide una clave creada por un admin del workspace.',
      pt: 'A API v1 agora inclui o Flow. Com uma chave com o novo escopo flows:run você pode listar seus flows, executar um que esteja ligado com seus próprios dados como gatilho e ler cada execução com seus passos. Uma execução fica na fila por padrão; envie "wait": true para receber o resultado na mesma resposta. A URL para executar está nas configurações de cada flow, ao lado de um link para a referência da API. Executar exige uma chave criada por um admin do workspace.',
    },
  ],
} satisfies ChangelogEntry;
