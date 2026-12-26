import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-0414-account-protection',
  date: '2026-12-17',
  title: {
    en: 'More protection against misuse of accounts',
    es: 'Más protección contra el mal uso de las cuentas',
    pt: 'Mais proteção contra o mau uso das contas',
  },
  items: [
    {
      product: 'platform',
      en: 'zerosoft can now suspend an account that breaks the terms. A suspended account can\'t sign in, and its public pages and API keys stop working.',
      es: 'zerosoft ahora puede suspender una cuenta que no cumple los términos. Una cuenta suspendida no puede entrar, y sus páginas públicas y sus API keys dejan de andar.',
      pt: 'O zerosoft agora pode suspender uma conta que não cumpre os termos. Uma conta suspensa não consegue entrar, e suas páginas públicas e chaves de API param de funcionar.',
    },
  ],
} satisfies ChangelogEntry;
