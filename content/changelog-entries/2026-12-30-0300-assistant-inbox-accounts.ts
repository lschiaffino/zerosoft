import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-0300-assistant-inbox-accounts',
  date: '2026-12-30',
  title: {
    en: 'The assistant knows your Inbox accounts and archive sync',
    es: 'El asistente conoce tus cuentas de Inbox y el archivado sincronizado',
    pt: 'O assistente conhece suas contas do Inbox e o arquivamento sincronizado',
  },
  items: [
    {
      product: 'inbox',
      en: 'Ask the assistant whether your WhatsApp is connected or whether archiving is syncing: it now looks at your own Inbox accounts and says, for each number by its last 4 digits, whether archiving works both ways and how to fix it when it does not. It used to look at the workspace connections instead, find nothing and say the feature did not exist. Archive sync with WhatsApp also shows up when you search Settings.',
      es: 'Preguntale al asistente si tu WhatsApp está conectado o si el archivado se está sincronizando: ahora mira tus propias cuentas de Inbox y te dice, por cada número con sus 4 últimos dígitos, si el archivado anda en los dos sentidos y cómo arreglarlo si no. Antes miraba las conexiones del workspace, no encontraba nada y decía que la función no existía. El archivado sincronizado con WhatsApp también aparece al buscar en Ajustes.',
      pt: 'Pergunte ao assistente se seu WhatsApp está conectado ou se o arquivamento está sincronizando: agora ele olha suas próprias contas do Inbox e diz, para cada número pelos 4 últimos dígitos, se o arquivamento funciona nos dois sentidos e como resolver quando não funciona. Antes ele olhava as conexões do workspace, não achava nada e dizia que a função não existia. O arquivamento sincronizado com o WhatsApp também aparece ao buscar em Ajustes.',
    },
  ],
} satisfies ChangelogEntry;
