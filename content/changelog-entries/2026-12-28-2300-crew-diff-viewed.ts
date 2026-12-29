import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-2300-crew-diff-viewed',
  date: '2026-12-28',
  title: {
    en: 'Crew: mark files as viewed in the diff',
    es: 'Crew: marcá como vistos los archivos del diff',
    pt: 'Crew: marque como vistos os arquivos do diff',
  },
  items: [
    {
      product: 'crew',
      en: 'Each file in the Changes tab of a task or workspace has a Viewed checkbox. It folds the file, a line on top counts how many you have viewed, and it stays that way when you come back. After a follow-up, the files the agent changed again open by themselves with "new changes since you viewed it", so you only reread what is new. It is saved in your browser, just for you.',
      es: 'Cada archivo de la pestaña Cambios de una tarea o un workspace tiene una casilla Visto. Pliega el archivo, una línea arriba cuenta cuántos viste, y queda así cuando volvés. Después de un seguimiento, los archivos que el agente volvió a cambiar se abren solos con "cambios nuevos desde que lo viste", así releés solo lo nuevo. Se guarda en tu navegador, solo para vos.',
      pt: 'Cada arquivo da aba Alterações de uma tarefa ou workspace tem uma caixa Visto. Ela recolhe o arquivo, uma linha no topo conta quantos você viu, e fica assim quando você volta. Depois de um acompanhamento, os arquivos que o agente mudou de novo abrem sozinhos com "mudanças novas desde que você viu", então você relê só o que é novo. Fica salvo no seu navegador, só para você.',
    },
  ],
} satisfies ChangelogEntry;
