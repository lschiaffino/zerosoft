import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-1800-wa-privacy',
  date: '2026-12-29',
  title: {
    en: 'Lines and Inbox: WhatsApp privacy of a number, without the phone',
    es: 'Lines e Inbox: la privacidad de WhatsApp de un número, sin el teléfono',
    pt: 'Lines e Inbox: a privacidade do WhatsApp de um número, sem o celular',
  },
  items: [
    {
      product: 'groups',
      en: 'Like Settings › Privacy in WhatsApp Web: in Settings › Numbers, open a line and choose Privacy. You see who can see your last seen and when you are online, your profile photo and your about, who can add you to groups, and whether read receipts are on. Pick another option and it changes on WhatsApp right away.',
      es: 'Como Ajustes › Privacidad de WhatsApp Web: en Ajustes › Números, abrí una línea y elegí Privacidad. Ves quién puede ver tu última vez y cuándo estás en línea, tu foto del perfil y tu info, quién te puede agregar a grupos y si las confirmaciones de lectura están prendidas. Elegí otra opción y cambia en WhatsApp en el acto.',
      pt: 'Como Configurações › Privacidade do WhatsApp Web: em Ajustes › Números, abra uma linha e escolha Privacidade. Você vê quem pode ver seu visto por último e quando você está online, sua foto do perfil e seu recado, quem pode adicionar você a grupos e se as confirmações de leitura estão ligadas. Escolha outra opção e ela muda no WhatsApp na hora.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox: in Settings, Privacy on the card of each WhatsApp number.',
      es: 'Lo mismo en Inbox: en Ajustes, Privacidad en la tarjeta de cada número de WhatsApp.',
      pt: 'O mesmo no Inbox: em Ajustes, Privacidade no cartão de cada número do WhatsApp.',
    },
  ],
} satisfies ChangelogEntry;
