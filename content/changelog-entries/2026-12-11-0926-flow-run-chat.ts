import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-0926-flow-run-chat',
  date: '2026-12-11',
  title: {
    en: 'Track and Flow: follow a flow run as a chat with its agent',
    es: 'Track y Flow: seguir una corrida de un flow como un chat con su agente',
    pt: 'Track e Flow: acompanhar uma execução de um flow como um chat com o agente',
  },
  items: [
    {
      product: 'track',
      en: 'An issue now lists the flow runs that ran on it, from ⌘K › Run flow… or from an issue event. Open one to see, step by step, what the flow asked its agent, what the agent replied and which tools it used, each step with its output, and any approval it is waiting on. The view updates while the run is going. When it ends you can write a follow-up: it goes to the agent of the run, with its tools, if you started that conversation; otherwise Flow\'s AI answers using only what the run did. Only the person who started a run sees its data, and only people who can run the flow can write to it.',
      es: 'Un issue ahora lista las corridas de flows que corrieron sobre él, desde ⌘K › Correr flow… o por un evento del issue. Abrí una para ver, paso a paso, qué le pidió el flow a su agente, qué respondió y qué herramientas usó, cada paso con su salida y la aprobación que esté esperando. La vista se actualiza mientras la corrida anda. Cuando termina podés escribirle un mensaje de seguimiento: va al agente de la corrida, con sus herramientas, si esa conversación es tuya; si no, responde la IA de Flow usando solo lo que hizo la corrida. Solo quien empezó una corrida ve sus datos, y solo quien puede correr el flow le puede escribir.',
      pt: 'Um issue agora lista as execuções de flows que rodaram nele, pelo ⌘K › Rodar flow… ou por um evento do issue. Abra uma para ver, passo a passo, o que o flow pediu ao agente, o que ele respondeu e quais ferramentas usou, cada passo com a saída e a aprovação que estiver aguardando. A tela se atualiza enquanto a execução roda. Quando ela termina, você pode escrever uma mensagem de acompanhamento: ela vai para o agente da execução, com as ferramentas dele, se a conversa for sua; se não, a IA do Flow responde usando só o que a execução fez. Só quem começou uma execução vê os dados dela, e só quem pode rodar o flow pode escrever para ela.',
    },
    {
      product: 'flow',
      en: 'In a flow\'s runs, "Open as chat" shows the same view for any run.',
      es: 'En las corridas de un flow, "Abrir como chat" muestra la misma vista para cualquier corrida.',
      pt: 'Nas execuções de um flow, "Abrir como chat" mostra a mesma tela para qualquer execução.',
    },
  ],
} satisfies ChangelogEntry;
