import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-1630-docs-present',
  date: '2027-01-01',
  title: {
    en: 'Docs: present a page as slides',
    es: 'Docs: presentá una página como diapositivas',
    pt: 'Docs: apresente uma página como slides',
  },
  items: [
    {
      product: 'docs',
      en: 'Choose Present in the page menu, or press Cmd+Option+P (Ctrl+Alt+P on Windows). The page icon and title make the first slide, and each divider starts a new one. Move with the arrows or Space, jump with Home and End, and leave with Esc. Links and toggles still work, and there\'s full screen on the computer. On a phone, use the buttons or swipe. People who can only read the page can present it too.',
      es: 'Elegí Presentar en el menú de la página, o tocá Cmd+Option+P (Ctrl+Alt+P en Windows). El ícono y el título de la página son la primera diapositiva, y cada divisor arranca una nueva. Pasá con las flechas o Espacio, saltá con Inicio y Fin, y salí con Esc. Los links y los toggles siguen andando, y en la compu tenés pantalla completa. En el teléfono, usá los botones o deslizá. Quien solo puede leer la página también la puede presentar.',
      pt: 'Escolha Apresentar no menu da página, ou aperte Cmd+Option+P (Ctrl+Alt+P no Windows). O ícone e o título da página são o primeiro slide, e cada divisor começa um novo. Passe com as setas ou Espaço, pule com Home e End, e saia com Esc. Links e toggles continuam funcionando, e no computador tem tela cheia. No celular, use os botões ou deslize. Quem só pode ler a página também pode apresentar.',
    },
  ],
} satisfies ChangelogEntry;
