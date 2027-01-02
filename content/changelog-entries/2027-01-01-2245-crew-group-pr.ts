import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-2245-crew-group-pr',
  date: '2027-01-01',
  title: {
    en: 'Crew: join the parts of a split request in one pull request',
    es: 'Crew: juntá las partes de un pedido repartido en un solo pull request',
    pt: 'Crew: junte as partes de um pedido dividido em um único pull request',
  },
  items: [
    {
      product: 'crew',
      en: 'When you split a request into tasks, each part ran on its own branch and you ended up with one pull request per part. Now, once the parts finish, "Join in one pull request" in the group puts the changes of every finished part on one branch and opens a single pull request that lists the parts. A file two parts edited in different places is merged line by line. If two parts changed the same lines, nothing is opened and Crew tells you which files and parts clash, so you can send a follow-up to one of them. After a follow-up, "Push the parts’ new changes" adds them to the same pull request as another commit. Only the person who split the request can do it, with their GitHub account, and each part keeps its own branch.',
      es: 'Cuando repartías un pedido en tareas, cada parte corría en su rama y terminabas con un pull request por parte. Ahora, cuando las partes terminan, "Juntar en un pull request" en el grupo pone los cambios de todas las partes terminadas en una rama y abre un solo pull request con la lista de partes. Un archivo que dos partes tocaron en lugares distintos se junta línea por línea. Si dos partes cambiaron las mismas líneas, no se abre nada y Crew te dice qué archivos y qué partes se pisan, así le mandás un seguimiento a una de ellas. Después de un seguimiento, "Subir lo nuevo de las partes" lo suma al mismo pull request como otro commit. Lo hace solo quien repartió el pedido, con su cuenta de GitHub, y cada parte sigue con su rama.',
      pt: 'Quando você dividia um pedido em tarefas, cada parte rodava no seu branch e você terminava com um pull request por parte. Agora, quando as partes terminam, "Juntar em um pull request" no grupo coloca as mudanças de todas as partes prontas em um branch e abre um único pull request com a lista de partes. Um arquivo que duas partes mudaram em lugares diferentes é juntado linha por linha. Se duas partes mudaram as mesmas linhas, nada é aberto e o Crew mostra quais arquivos e quais partes se chocam, para você mandar um acompanhamento a uma delas. Depois de um acompanhamento, "Enviar o que há de novo nas partes" adiciona isso ao mesmo pull request como outro commit. Só quem dividiu o pedido pode fazer isso, com a sua conta do GitHub, e cada parte continua com seu branch.',
    },
  ],
} satisfies ChangelogEntry;
