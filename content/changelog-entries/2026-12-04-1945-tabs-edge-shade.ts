import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-1945-tabs-edge-shade',
  date: '2026-12-04',
  title: {
    en: 'Tab rows that slide sideways fade out where more tabs are, in every look',
    es: 'Las filas de pestañas que se deslizan se esfuman donde hay más, en todos los aspectos',
    pt: 'As fileiras de abas que deslizam esmaecem onde há mais, em todos os visuais',
  },
  items: [
    {
      product: 'platform',
      en: 'When a row of tabs does not fit, as in app settings on a phone, the edge where more tabs continue now fades into the background, and nothing fades when the row fits. It works the same in all five looks, light and dark: Liquid showed no hint at all, so a cut-off name read like broken text, and the settings sections of Lines, Calendar, CRM and others had the hint only in some apps. The row only scrolls to the open tab when that tab is cut off, so the first name stays whole when you arrive. A tab you move to with the keyboard stays clear of the faded edge.',
      es: 'Cuando una fila de pestañas no entra, como en los ajustes de las apps en el teléfono, el borde donde siguen las demás ahora se esfuma en el fondo, y nada se esfuma si la fila entra. Funciona igual en los cinco aspectos, en claro y oscuro: en Líquido no había ninguna pista y un nombre cortado parecía texto roto, y las secciones de ajustes de Lines, Calendar, CRM y otras la tenían solo en algunas apps. La fila se corre hasta la pestaña abierta solo si esa pestaña queda cortada, así el primer nombre se ve entero al entrar. La pestaña a la que llegás con el teclado queda lejos del borde esfumado.',
      pt: 'Quando uma fileira de abas não cabe, como nas configurações dos apps no celular, a borda onde continuam as outras agora esmaece no fundo, e nada esmaece quando a fileira cabe. Funciona igual nos cinco visuais, no claro e no escuro: no Líquido não havia nenhuma pista e um nome cortado parecia texto quebrado, e as seções de configurações do Lines, do Calendar, do CRM e de outros a tinham só em alguns apps. A fileira só rola até a aba aberta quando essa aba fica cortada, então o primeiro nome aparece inteiro ao entrar. A aba a que você chega pelo teclado fica longe da borda esmaecida.',
    },
  ],
} satisfies ChangelogEntry;
