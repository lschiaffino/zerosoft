import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-track-releases-ci',
  date: '2026-11-30',
  title: {
    en: 'Track: releases reported from your CI',
    es: 'Track: releases avisados desde tu CI',
    pt: 'Track: releases avisados pelo seu CI',
  },
  items: [
    {
      product: 'track',
      en: 'A step in your CI can now report each deploy to Track, like Linear\'s release CLI: it finds or creates the release for the version, adds the issues mentioned in the commits or branch names, and when you mark it released it publishes it and moves unfinished issues to the next open release. The step is ready to copy in Track › Settings › API and MCP.',
      es: 'Un paso de tu CI ahora puede avisarle cada deploy a Track, como el CLI de releases de Linear: busca o crea el release de la versión, suma los issues mencionados en los commits o en los nombres de rama, y cuando lo marcás publicado lo publica y pasa los issues sin terminar al próximo release abierto. El paso está listo para copiar en Track › Ajustes › API y MCP.',
      pt: 'Um passo do seu CI agora pode avisar cada deploy ao Track, como o CLI de releases do Linear: busca ou cria o release da versão, adiciona os issues mencionados nos commits ou nos nomes de branch e, quando você marca como publicado, publica e passa os issues não terminados para o próximo release aberto. O passo está pronto para copiar em Track › Configurações › API e MCP.',
    },
  ],
} satisfies ChangelogEntry;
