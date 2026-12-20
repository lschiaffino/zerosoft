import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-1342-chat-messenger-rtl',
  date: '2026-12-20',
  title: {
    en: 'Chat: the messenger speaks Arabic and Hebrew, right to left',
    es: 'Chat: el messenger habla árabe y hebreo, de derecha a izquierda',
    pt: 'Chat: o messenger fala árabe e hebraico, da direita para a esquerda',
  },
  items: [
    {
      product: 'chat',
      en: 'The Chat messenger now comes in Arabic and Hebrew, 17 languages in all. In those two the whole window flips right to left: header, messages, forms, banners and tours. It picks them from the page or the browser, or you can fix one per widget in Widgets › Widget language. A message written in another script keeps its own direction, in the messenger and in the inbox.',
      es: 'El messenger de Chat ahora viene en árabe y hebreo, 17 idiomas en total. En esos dos toda la ventana se da vuelta de derecha a izquierda: cabecera, mensajes, formularios, banners y tours. Los elige según la página o el navegador, o lo fijás por widget en Widgets › Idioma del widget. Un mensaje escrito en otra escritura mantiene su propia dirección, en el messenger y en la bandeja.',
      pt: 'O messenger do Chat agora vem em árabe e hebraico, 17 idiomas no total. Nesses dois a janela inteira vira da direita para a esquerda: cabeçalho, mensagens, formulários, banners e tours. Ele escolhe pela página ou pelo navegador, ou você fixa um por widget em Widgets › Idioma do widget. Uma mensagem escrita em outra escrita mantém a própria direção, no messenger e na caixa de entrada.',
    },
  ],
} satisfies ChangelogEntry;
