import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-agents-ab-promote-keeps-test',
  date: '2027-01-02',
  title: {
    en: 'Agents: a failed promotion no longer ends the A/B test',
    es: 'Agents: si no se puede promover la versión B, el test A/B sigue',
    pt: 'Agents: se a versão B não puder ser promovida, o teste A/B continua',
  },
  items: [
    {
      product: 'agents',
      en: 'When version B of an A/B test pointed at something deleted during the test (a Docs page, a Track project, a flow), Promote showed an error but still ended the test, with A staying live and the results gone. Now the test keeps running until B can go live, or until you stop it.',
      es: 'Si la versión B de un test A/B usaba algo que se borró durante el test (una página de Docs, un proyecto de Track, un flujo), Promover mostraba un error pero igual terminaba el test: A quedaba en vivo y se perdían los resultados. Ahora el test sigue corriendo hasta que B pueda quedar en vivo o hasta que lo pares.',
      pt: 'Se a versão B de um teste A/B usava algo apagado durante o teste (uma página do Docs, um projeto do Track, um fluxo), Promover mostrava um erro mas encerrava o teste mesmo assim: A ficava no ar e os resultados se perdiam. Agora o teste continua rodando até B poder ir ao ar ou até você parar.',
    },
  ],
} satisfies ChangelogEntry;
