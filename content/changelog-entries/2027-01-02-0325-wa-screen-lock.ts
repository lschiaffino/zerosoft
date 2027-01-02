import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-0325-wa-screen-lock',
  date: '2027-01-02',
  title: {
    en: 'Screen lock in Lines and Inbox, like WhatsApp Web',
    es: 'Bloqueo de pantalla en Lines e Inbox, como WhatsApp Web',
    pt: 'Bloqueio de tela no Lines e no Inbox, como no WhatsApp Web',
  },
  items: [
    {
      product: 'groups',
      en: 'Settings › Appearance › Screen lock covers Lines after 1, 15 or 60 minutes without use, and it opens again with the PIN of your locked chats. The lock button next to the search, or Ctrl+Alt+L, locks it right away. Forgot the PIN? Log out from the lock screen.',
      es: 'Ajustes › Apariencia › Bloqueo de pantalla tapa Lines después de 1, 15 o 60 minutos sin uso, y se vuelve a abrir con el PIN de tus chats bloqueados. El candado al lado de la búsqueda, o Ctrl+Alt+L, la bloquea en el momento. ¿Olvidaste el PIN? Cerrá sesión desde la pantalla bloqueada.',
      pt: 'Ajustes › Aparência › Bloqueio de tela cobre o Lines depois de 1, 15 ou 60 minutos sem uso, e ele abre de novo com o PIN das suas conversas trancadas. O cadeado ao lado da busca, ou Ctrl+Alt+L, bloqueia na hora. Esqueceu o PIN? Saia pela tela bloqueada.',
    },
    {
      product: 'inbox',
      en: 'The same screen lock in Inbox, from Settings: one setting for both apps, with the same PIN, the lock button in the list and Ctrl+Alt+L.',
      es: 'El mismo bloqueo de pantalla en Inbox, desde Ajustes: un ajuste para las dos apps, con el mismo PIN, el candado en la lista y Ctrl+Alt+L.',
      pt: 'O mesmo bloqueio de tela no Inbox, pelos Ajustes: um ajuste para os dois apps, com o mesmo PIN, o cadeado na lista e Ctrl+Alt+L.',
    },
  ],
} satisfies ChangelogEntry;
