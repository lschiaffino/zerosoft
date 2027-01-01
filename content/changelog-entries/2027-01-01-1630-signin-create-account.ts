import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-1630-signin-create-account',
  date: '2027-01-01',
  title: {
    en: 'Sign in: the page says it also creates your account',
    es: 'Entrar: la página dice que también crea tu cuenta',
    pt: 'Entrar: a página diz que também cria sua conta',
  },
  items: [
    {
      product: 'platform',
      en: '"Start free" took new people to a page titled "Sign in to zerosoft". It now reads "Sign in or create your account" and says that the first sign-in creates the account. The Google button has the same height and font as the email field and the "Email me a code" button under it.',
      es: '"Empezá gratis" llevaba a las personas nuevas a una página que decía "Entrá a zerosoft". Ahora dice "Entrá o creá tu cuenta" y aclara que la primera vez que entrás se crea la cuenta. El botón de Google tiene la misma altura y letra que el campo de email y el botón "Mandame un código" de abajo.',
      pt: '"Comece grátis" levava as pessoas novas a uma página que dizia "Entre na zerosoft". Agora diz "Entre ou crie sua conta" e explica que a conta é criada na primeira vez que você entra. O botão do Google tem a mesma altura e letra que o campo de email e o botão de enviar o código embaixo.',
    },
  ],
} satisfies ChangelogEntry;
