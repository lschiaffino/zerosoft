import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-2055-wa-new-group-shortcut',
  date: '2026-12-31',
  title: {
    en: 'Lines and Inbox: Ctrl+Alt+Shift+N starts a new group, like WhatsApp Web',
    es: 'Lines e Inbox: Ctrl+Alt+Shift+N arranca un grupo nuevo, como en WhatsApp Web',
    pt: 'Lines e Inbox: Ctrl+Alt+Shift+N começa um grupo novo, como no WhatsApp Web',
  },
  items: [
    {
      product: 'groups',
      en: 'Ctrl+Alt+Shift+N (Cmd+Ctrl+Shift+N on a Mac) opens the new WhatsApp group form, the same one as New group in the new chat panel. It is listed with the other WhatsApp Web shortcuts.',
      es: 'Ctrl+Alt+Shift+N (Cmd+Ctrl+Shift+N en Mac) abre el formulario de grupo de WhatsApp nuevo, el mismo de Grupo nuevo en el panel de chat nuevo. Está en la lista con los demás atajos de WhatsApp Web.',
      pt: 'Ctrl+Alt+Shift+N (Cmd+Ctrl+Shift+N no Mac) abre o formulário de grupo novo do WhatsApp, o mesmo de Novo grupo no painel de conversa nova. Ele aparece na lista com os outros atalhos do WhatsApp Web.',
    },
    {
      product: 'inbox',
      en: 'Ctrl+Alt+Shift+N (Cmd+Ctrl+Shift+N on a Mac) opens the new chat panel straight on Add group members, when a WhatsApp number is connected. Ctrl+Alt+N still opens a new chat.',
      es: 'Ctrl+Alt+Shift+N (Cmd+Ctrl+Shift+N en Mac) abre el panel de chat nuevo directo en Agregar participantes, cuando hay un número de WhatsApp conectado. Ctrl+Alt+N sigue abriendo un chat nuevo.',
      pt: 'Ctrl+Alt+Shift+N (Cmd+Ctrl+Shift+N no Mac) abre o painel de conversa nova direto em Adicionar participantes, quando há um número de WhatsApp conectado. Ctrl+Alt+N continua abrindo uma conversa nova.',
    },
  ],
} satisfies ChangelogEntry;
