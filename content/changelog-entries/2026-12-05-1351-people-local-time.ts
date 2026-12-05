import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-1351-people-local-time',
  date: '2026-12-05',
  title: {
    en: 'People: see what time it is for each teammate',
    es: 'People: mirá qué hora es para cada persona del equipo',
    pt: 'People: veja que horas são para cada pessoa do time',
  },
  items: [
    {
      product: 'people',
      en: 'Profiles now have a time zone. Each person picks theirs when editing their details (with a shortcut to the one on their device), or HR sets it. The directory and the profile show their local time with the UTC offset, updated every minute. If the workspace hides locations, the time zone is hidden the same way.',
      es: 'Las fichas ahora tienen zona horaria. Cada persona elige la suya al editar sus datos (con un atajo a la de su dispositivo), o la carga HR. El directorio y la ficha muestran su hora local con el desfase de UTC, actualizada cada minuto. Si el workspace oculta las ubicaciones, la zona horaria se oculta igual.',
      pt: 'Os perfis agora têm fuso horário. Cada pessoa escolhe o seu ao editar seus dados (com um atalho para o do dispositivo), ou o RH define. O diretório e o perfil mostram a hora local com a diferença de UTC, atualizada a cada minuto. Se o workspace oculta as localizações, o fuso horário fica oculto do mesmo jeito.',
    },
  ],
} satisfies ChangelogEntry;
