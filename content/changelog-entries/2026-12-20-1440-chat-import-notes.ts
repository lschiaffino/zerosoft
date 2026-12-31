import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-1440-chat-import-notes',
  date: '2026-12-20',
  title: {
    en: 'Chat: importing from Intercom or Crisp brings internal notes and who wrote each reply',
    es: 'Chat: importar desde Intercom o Crisp trae las notas internas y quién escribió cada respuesta',
    pt: 'Chat: importar do Intercom ou Crisp traz as notas internas e quem escreveu cada resposta',
  },
  items: [
    {
      product: 'chat',
      en: 'Chat › Import now brings the internal notes of each Intercom or Crisp conversation. They land as notes, so only your team sees them, and they do not change the last activity of the conversation. Imported replies and notes show the name of the teammate who wrote them in the other tool, and a reply with no name shows Team instead of You. The result tells you how many notes came in.',
      es: 'Chat › Importar ahora trae las notas internas de cada conversación de Intercom o Crisp. Entran como notas, así que solo las ve tu equipo, y no cambian la última actividad de la conversación. Las respuestas y notas importadas muestran el nombre de quien las escribió en la otra herramienta, y una respuesta sin nombre dice Equipo en lugar de Tú. El resultado dice cuántas notas entraron.',
      pt: 'Chat › Importar agora traz as notas internas de cada conversa do Intercom ou Crisp. Elas entram como notas, então só a sua equipe vê, e não mudam a última atividade da conversa. As respostas e notas importadas mostram o nome de quem as escreveu na outra ferramenta, e uma resposta sem nome mostra Equipe em vez de Você. O resultado diz quantas notas entraram.',
    },
  ],
} satisfies ChangelogEntry;
