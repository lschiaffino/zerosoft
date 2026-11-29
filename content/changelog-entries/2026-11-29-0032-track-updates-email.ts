import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-track-updates-email',
  date: '2026-11-29',
  title: {
    en: 'Track: a summary email of project updates',
    es: 'Track: un email con el resumen de los updates',
    pt: 'Track: um e-mail com o resumo dos updates',
  },
  items: [
    {
      product: 'track',
      en: 'Turn on the Track updates summary in Settings › Notifications to get, every morning or on Monday mornings, the new updates on projects and initiatives you lead, are a member of or follow, with their health and a link to each. It covers the workspace you\'re in (updates from your other workspaces wait until you\'re back there), only goes out when there is something new, never includes your own updates, and follows what you can see in Track when it is sent: a project linked to a private team only reaches people who can see that team. Unsubscribe with one click from the email.',
      es: 'Prendé el resumen de updates de Track en Ajustes › Avisos para recibir, cada mañana o los lunes, los updates nuevos de los projects e iniciativas que liderás, de los que sos miembro o que seguís, con su estado y un link a cada uno. Es del workspace en el que estás (lo de tus otros workspaces espera a que vuelvas a ellos), solo sale cuando hay algo nuevo, no incluye tus propios updates y sigue lo que podés ver en Track cuando se manda: un project vinculado a un team privado solo le llega a quien ve ese team. Te das de baja con un clic desde el email.',
      pt: 'Ative o resumo de updates do Track em Ajustes › Avisos para receber, toda manhã ou às segundas, os updates novos dos projects e iniciativas que você lidera, dos quais é membro ou que segue, com o status e um link para cada um. É do workspace em que você está (o dos seus outros workspaces espera você voltar a eles), só é enviado quando há algo novo, não inclui seus próprios updates e segue o que você pode ver no Track quando é enviado: um project vinculado a um team privado só chega a quem vê esse team. Cancele com um clique pelo e-mail.',
    },
  ],
} satisfies ChangelogEntry;
