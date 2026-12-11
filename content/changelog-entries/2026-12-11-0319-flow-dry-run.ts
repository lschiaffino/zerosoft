import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-0319-flow-dry-run',
  date: '2026-12-11',
  title: {
    en: 'Flow: dry run',
    es: 'Flow: correr en seco',
    pt: 'Flow: rodar a seco',
  },
  items: [
    {
      product: 'flow',
      en: 'Test run has a Dry run option. The flow runs with your test data, but actions that send or change something (emails, messages, issues, CRM and Docs changes, integrations, HTTP requests other than GET, sub-flows) only show what they would do, with the data filled in. Conditions, data steps, AI steps and lookups run as usual, and approvals and waits continue without waiting. The run is marked as a dry run, and each action that did not run says so.',
      es: 'Probar tiene la opción Correr en seco. El flow corre con tus datos de prueba, pero las acciones que mandan o cambian algo (emails, mensajes, issues, cambios en el CRM y en Docs, integraciones, pedidos HTTP que no son GET, sub-flows) solo muestran qué harían, con los datos completados. Las condiciones, los pasos de datos, los de IA y las búsquedas corren como siempre, y las aprobaciones y esperas siguen sin esperar. La corrida queda marcada como en seco, y cada acción que no se ejecutó lo dice.',
      pt: 'Testar tem a opção Rodar a seco. O flow roda com seus dados de teste, mas as ações que enviam ou alteram algo (emails, mensagens, issues, mudanças no CRM e no Docs, integrações, requisições HTTP que não são GET, sub-flows) só mostram o que fariam, com os dados preenchidos. Condições, passos de dados, de IA e buscas rodam normalmente, e aprovações e esperas seguem sem esperar. A execução fica marcada como a seco, e cada ação que não rodou avisa isso.',
    },
  ],
} satisfies ChangelogEntry;
