import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-1036-wa-shortcuts-delete-profile-settings',
  date: '2027-01-01',
  title: {
    en: 'Three more WhatsApp Web shortcuts in Lines and Inbox',
    es: 'Tres atajos más de WhatsApp Web en Lines e Inbox',
    pt: 'Mais três atalhos do WhatsApp Web no Lines e no Inbox',
  },
  items: [
    {
      product: 'groups',
      en: 'Ctrl+Alt+Backspace deletes the open chat after asking, Ctrl+Alt+P opens the WhatsApp profile of its line and Ctrl+Alt+, opens Settings, the same keys as WhatsApp Web. They work while you type and are in the shortcut list.',
      es: 'Ctrl+Alt+Backspace borra el chat abierto después de preguntar, Ctrl+Alt+P abre el perfil de WhatsApp de su línea y Ctrl+Alt+, abre Ajustes, las mismas teclas de WhatsApp Web. Andan mientras escribís y están en la lista de atajos.',
      pt: 'Ctrl+Alt+Backspace apaga a conversa aberta depois de perguntar, Ctrl+Alt+P abre o perfil do WhatsApp da linha dela e Ctrl+Alt+, abre as Configurações, as mesmas teclas do WhatsApp Web. Funcionam enquanto você digita e estão na lista de atalhos.',
    },
    {
      product: 'inbox',
      en: 'The same three in Inbox: Ctrl+Alt+Backspace removes the open chat from Inbox, asking first like Remove from Inbox in its menu, Ctrl+Alt+P opens the WhatsApp profile of its number and Ctrl+Alt+, opens Settings.',
      es: 'Los mismos tres en Inbox: Ctrl+Alt+Backspace saca el chat abierto de Inbox, preguntando antes como Sacar de Inbox en su menú, Ctrl+Alt+P abre el perfil de WhatsApp de su número y Ctrl+Alt+, abre Ajustes.',
      pt: 'Os mesmos três no Inbox: Ctrl+Alt+Backspace remove a conversa aberta do Inbox, perguntando antes como Remover do Inbox no menu dela, Ctrl+Alt+P abre o perfil do WhatsApp do número dela e Ctrl+Alt+, abre as Configurações.',
    },
  ],
} satisfies ChangelogEntry;
