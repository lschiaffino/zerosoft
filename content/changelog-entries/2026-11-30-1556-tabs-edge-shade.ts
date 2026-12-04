import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-1556-tabs-edge-shade',
  date: '2026-11-30',
  title: {
    en: 'Tab rows that slide sideways show where more tabs are, in every look',
    es: 'Las filas de pestañas que se deslizan muestran dónde hay más, en todos los aspectos',
    pt: 'As fileiras de abas que deslizam mostram onde há mais, em todos os visuais',
  },
  items: [
    {
      product: 'platform',
      en: 'When a row of tabs does not fit, as in the settings of Track or Docs on a phone, the edge where more tabs continue gets a soft shade. The Liquid look had no shade, so a cut-off name read like broken text; now it shows the same shade as the other looks, in light and dark. The open tab only moves the row when it is out of view, so a row that already shows it starts with its first name whole, and the open or focused tab stays clear of the shaded edge.',
      es: 'Cuando una fila de pestañas no entra, como en los ajustes de Track o Docs en el teléfono, el borde donde siguen las demás lleva una sombra suave. En el aspecto Líquido no había sombra y un nombre cortado parecía texto roto; ahora tiene la misma que los otros aspectos, en claro y oscuro. La pestaña abierta solo corre la fila si no se ve, así que una fila que ya la muestra arranca con el primer nombre entero, y la pestaña abierta o la que enfocás con el teclado queda fuera del borde sombreado.',
      pt: 'Quando uma fileira de abas não cabe, como nas configurações do Track ou do Docs no celular, a borda onde continuam as outras ganha uma sombra suave. No visual Líquido não havia sombra e um nome cortado parecia texto quebrado; agora ele tem a mesma sombra dos outros visuais, no claro e no escuro. A aba aberta só move a fileira quando não está à vista, então uma fileira que já a mostra começa com o primeiro nome inteiro, e a aba aberta ou a que está em foco pelo teclado fica longe da borda sombreada.',
    },
  ],
} satisfies ChangelogEntry;
