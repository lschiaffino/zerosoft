import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-0500-inbox-html-email',
  date: '2026-11-30',
  title: {
    en: 'Inbox: received emails with their formatting',
    es: 'Inbox: los correos recibidos con su formato',
    pt: 'Inbox: os e-mails recebidos com a formatação',
  },
  items: [
    {
      product: 'inbox',
      en: 'Emails you receive in Gmail now show with their own formatting, colors and layout, inside a separate frame that cannot run code. Images from other sites stay blocked until you click Load images, and links open in a new tab. Show as text switches to the plain version.',
      es: 'Los correos que recibís en Gmail ahora se ven con su formato, sus colores y su diseño, dentro de un marco aparte que no puede ejecutar código. Las imágenes de otros sitios quedan bloqueadas hasta que hacés clic en Cargar imágenes, y los links abren en otra pestaña. Ver como texto pasa a la versión simple.',
      pt: 'Os e-mails que você recebe no Gmail agora aparecem com a formatação, as cores e o layout deles, dentro de um quadro separado que não pode executar código. Imagens de outros sites ficam bloqueadas até você clicar em Carregar imagens, e os links abrem em outra aba. Ver como texto passa para a versão simples.',
    },
  ],
} satisfies ChangelogEntry;
