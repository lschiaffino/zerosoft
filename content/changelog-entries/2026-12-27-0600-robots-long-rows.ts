import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-robots-long-rows',
  date: '2026-12-27',
  title: {
    en: 'Robots: a very long row no longer stops the data table from updating',
    es: 'Robots: una fila muy larga ya no frena la tabla de datos',
    pt: 'Robots: uma linha muito longa não trava mais a tabela de dados',
  },
  items: [
    {
      product: 'robots',
      en: 'When a robot extracted a row of more than 20,000 characters (a long description, for example), the table in the Data tab stopped taking new rows from the next run on, and nothing reached your destinations. Now the longest values are shortened so the row fits, and tables already stuck catch up on their next run.',
      es: 'Cuando un robot sacaba una fila de más de 20.000 caracteres (una descripción larga, por ejemplo), la tabla de la pestaña Datos dejaba de sumar filas desde la corrida siguiente y no llegaba nada a tus envíos. Ahora se acortan los valores más largos para que la fila entre, y las tablas que ya estaban trabadas se ponen al día en su próxima corrida.',
      pt: 'Quando um robô extraía uma linha com mais de 20.000 caracteres (uma descrição longa, por exemplo), a tabela da aba Dados parava de receber linhas a partir da execução seguinte e nada chegava aos seus envios. Agora os valores mais longos são encurtados para a linha caber, e as tabelas que já estavam travadas se atualizam na próxima execução.',
    },
  ],
} satisfies ChangelogEntry;
